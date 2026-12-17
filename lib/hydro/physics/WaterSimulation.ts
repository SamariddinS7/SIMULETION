/**
 * Hydrodynamic Simulation Controller (Central Orchestrator)
 */

import type { DamGeometryConfig, HydraulicTelemetry } from '@/lib/dam/physics';
import {
  applyPrecipitationAndEvaporation,
  DEFAULT_CANYON_BOUNDARIES,
  DomainBoundaryConfig,
  injectUpstreamTributaryInflow,
} from './BoundaryConditions';
import { coupleGatesWithSolverGrid } from './DischargeModel';
import {
  createDefaultCanyonGates,
  GateKind,
  HydraulicGateState,
  setAllGatesTarget,
  setGateTarget,
  stepGateActuators,
} from './GateController';
import {
  defaultCanyonChannelBoulders,
  DEFAULT_CANYON_STRUCTURES,
  fillReservoirAndTailwater,
  initializeCanyonBathymetryAndStructures,
} from './HydraulicStructures';
import { computeWindShearKinematic } from './ManningFriction';
import { MassBalanceSnapshot, MassBalanceTracker } from './MassBalance';
import {
  ActiveComputeEngine,
  CANYON_DAM_GEOMETRY,
  computeDynamicViscosityPaS,
  computeKinematicViscosityM2s,
  computeWaterDensityKgM3,
  DEFAULT_ENVIRONMENT_STATE,
  DEFAULT_PHYSICS_CONFIG,
  EnvironmentState,
  HydroPhysicsConfig,
  QUALITY_PRESETS,
  QualityTier,
} from './PhysicsConfig';
import { evaluateGridReservoirMetrics, ReservoirMetrics } from './ReservoirModel';
import {
  advanceSolverSubstep,
  computeAdaptiveDt,
  ShallowWaterStepParams,
  ShallowWaterWorkspace,
} from './ShallowWaterSolver';
import { createCanyonGridSpec } from './WaterGrid';
import {
  createDefaultCanyonGauges,
  createDefaultCrossSections,
  CrossSectionReading,
  CrossSectionTransect,
  measureCrossSectionDischarge,
  sampleVirtualGauge,
  TelemetryTimeSeriesPoint,
  VirtualGauge,
  VirtualGaugeReading,
} from './WaterMeasurements';
import {
  computeTotalFluidVolumeM3,
  createWaterFieldState,
  updateDerivedFields,
  WaterFieldState,
} from './WaterState';

export interface HydroSimulationSnapshot {
  elapsedTimeS: number;
  stepCount: number;
  lastSubsteps: number;
  lastDtS: number;
  solverStepWallMs: number;
  activeEngine: ActiveComputeEngine;
  waterDensityKgM3: number;
  dynamicViscosityPaS: number;
  kinematicViscosityM2s: number;
  maxVelocityMps: number;
  maxFroude: number;
  tributaryInflowM3s: number;
  precipitationQ_m3s: number;
  evaporationQ_m3s: number;
  sluiceQ_m3s: number;
  spillwayQ_m3s: number;
  overtopQ_m3s: number;
  outflowTotalM3s: number;
  downstreamBoundaryOutflowM3s: number;
  reservoir: ReservoirMetrics;
  massBalance: MassBalanceSnapshot;
  gates: HydraulicGateState[];
  gaugeReadings: VirtualGaugeReading[];
  crossSectionReadings: CrossSectionReading[];
  legacyTelemetry: HydraulicTelemetry;
}

export class HydroWaterSimulation {
  config: HydroPhysicsConfig;
  environment: EnvironmentState;
  geom: DamGeometryConfig;
  boundaries: DomainBoundaryConfig;
  state: WaterFieldState;
  workspace: ShallowWaterWorkspace;
  gates: HydraulicGateState[];
  gauges: VirtualGauge[];
  crossSections: CrossSectionTransect[];
  massTracker: MassBalanceTracker;

  tributaryInflowM3s = 140.0;
  initialPoolElevationM = 66.0;
  elapsedTimeS = 0;
  stepCount = 0;
  activeEngine: ActiveComputeEngine = 'cpu-sync';
  commandRevision = 0;
  stateResetRevision = 0;

  private accumulatorS = 0;
  private lastSubsteps = 0;
  private lastDtS = 0;
  private lastSolverMs = 0;
  private maxVelocityMps = 0;
  private maxFroude = 0;
  private lastSluiceQ = 0;
  private lastSpillwayQ = 0;
  private lastOvertopQ = 0;
  private lastBoundaryOutflowQ = 0;
  private lastPrecipQ = 0;
  private lastEvapQ = 0;
  private history: TelemetryTimeSeriesPoint[] = [];
  private lastHistorySampleS = -10;

  constructor(options?: {
    config?: Partial<HydroPhysicsConfig>;
    environment?: Partial<EnvironmentState>;
    initialPoolElevationM?: number;
    tributaryInflowM3s?: number;
  }) {
    this.config = { ...DEFAULT_PHYSICS_CONFIG, ...(options?.config ?? {}) };
    this.environment = { ...DEFAULT_ENVIRONMENT_STATE, ...(options?.environment ?? {}) };
    this.geom = { ...CANYON_DAM_GEOMETRY };
    this.boundaries = { ...DEFAULT_CANYON_BOUNDARIES };
    if (options?.initialPoolElevationM !== undefined) {
      this.initialPoolElevationM = options.initialPoolElevationM;
    }
    if (options?.tributaryInflowM3s !== undefined) {
      this.tributaryInflowM3s = options.tributaryInflowM3s;
    }

    const preset = QUALITY_PRESETS[this.config.qualityTier];
    const spec = createCanyonGridSpec(preset.nx, preset.nz);
    this.state = createWaterFieldState(spec);
    this.workspace = new ShallowWaterWorkspace(spec.nx, spec.nz);
    this.gates = createDefaultCanyonGates();
    this.gauges = createDefaultCanyonGauges();
    this.crossSections = createDefaultCrossSections();
    this.massTracker = new MassBalanceTracker();

    this.initializeSceneState();
  }

  initializeSceneState(): void {
    initializeCanyonBathymetryAndStructures(
      this.state,
      DEFAULT_CANYON_STRUCTURES,
      defaultCanyonChannelBoulders()
    );
    fillReservoirAndTailwater(this.state, this.initialPoolElevationM, 2.2, 0.0);
    updateDerivedFields(this.state, this.config.dryThresholdM, true);

    const initVol = computeTotalFluidVolumeM3(this.state);
    this.massTracker.reset(initVol);
    this.elapsedTimeS = 0;
    this.stepCount = 0;
    this.accumulatorS = 0;
    this.lastSubsteps = 0;
    this.lastDtS = 0;
    this.lastSluiceQ = 0;
    this.lastSpillwayQ = 0;
    this.lastOvertopQ = 0;
    this.lastBoundaryOutflowQ = 0;
    this.lastPrecipQ = 0;
    this.lastEvapQ = 0;
    this.history = [];
    this.lastHistorySampleS = -10;
    this.recordHistoryIfDue(true);
    this.stateResetRevision += 1;
  }

  rebuildGridForQuality(tier: QualityTier): void {
    if (tier === this.config.qualityTier) return;
    this.config = { ...this.config, qualityTier: tier };
    const preset = QUALITY_PRESETS[tier];
    const spec = createCanyonGridSpec(preset.nx, preset.nz);
    this.state = createWaterFieldState(spec);
    this.workspace = new ShallowWaterWorkspace(spec.nx, spec.nz);
    this.initializeSceneState();
    this.commandRevision += 1;
  }

  reset(initialPoolElevationM?: number): void {
    if (initialPoolElevationM !== undefined) {
      this.initialPoolElevationM = initialPoolElevationM;
    }
    this.gates = createDefaultCanyonGates();
    this.initializeSceneState();
    this.commandRevision += 1;
  }

  setTributaryInflow(qM3s: number): void {
    this.tributaryInflowM3s = Math.max(0, qM3s);
    this.commandRevision += 1;
  }

  updateEnvironment(patch: Partial<EnvironmentState>): void {
    this.environment = { ...this.environment, ...patch };
    if (patch.waterTemperatureC !== undefined) {
      this.config = { ...this.config, waterTemperatureC: patch.waterTemperatureC };
    }
    this.commandRevision += 1;
  }

  updatePhysicsConfig(patch: Partial<HydroPhysicsConfig>): void {
    if (patch.qualityTier && patch.qualityTier !== this.config.qualityTier) {
      this.rebuildGridForQuality(patch.qualityTier);
    }
    this.config = { ...this.config, ...patch };
    this.commandRevision += 1;
  }

  setActiveEngine(engine: ActiveComputeEngine): void {
    this.activeEngine = engine;
  }

  applyScenario(
    scenarioId: 'photo_match' | 'monsoon_flood' | 'evacuation' | 'dambreak_surge' | 'low_flow'
  ): void {
    if (scenarioId === 'photo_match') {
      this.reset(66.0);
      this.tributaryInflowM3s = 140;
      this.environment = {
        ...this.environment,
        rainfallMmH: 8,
        windSpeedMps: 4.5,
        turbidity: 0.22,
      };
      this.setGateOpeningTarget('sluice_center', 75, true);
      this.setAllGatesOpeningTarget(0, 'spillway_radial', true);
    } else if (scenarioId === 'monsoon_flood') {
      this.reset(71.5);
      this.tributaryInflowM3s = 460;
      this.environment = {
        ...this.environment,
        rainfallMmH: 65,
        windSpeedMps: 14,
        turbidity: 0.65,
      };
      this.setGateOpeningTarget('sluice_center', 100, false);
      this.setAllGatesOpeningTarget(45, 'spillway_radial', false);
    } else if (scenarioId === 'evacuation') {
      this.tributaryInflowM3s = 160;
      this.environment = { ...this.environment, rainfallMmH: 0, turbidity: 0.38 };
      this.setAllGatesOpeningTarget(100, undefined, false);
    } else if (scenarioId === 'dambreak_surge') {
      this.reset(75.0);
      this.tributaryInflowM3s = 320;
      this.environment = {
        ...this.environment,
        rainfallMmH: 25,
        windSpeedMps: 11,
        turbidity: 0.72,
      };
      this.setAllGatesOpeningTarget(100, undefined, true);
    } else if (scenarioId === 'low_flow') {
      this.reset(58.0);
      this.tributaryInflowM3s = 45;
      this.environment = {
        ...this.environment,
        rainfallMmH: 0,
        windSpeedMps: 2.0,
        turbidity: 0.1,
      };
      this.setAllGatesOpeningTarget(0, undefined, true);
      this.setGateOpeningTarget('sluice_center', 20, true);
    }
    this.commandRevision += 1;
  }

  applyWorkerStepFields(params: {
    snapshot: HydroSimulationSnapshot;
    h?: Float32Array;
    u?: Float32Array;
    v?: Float32Array;
    foam?: Float32Array;
    latestHistoryPoint?: TelemetryTimeSeriesPoint;
  }): void {
    const { snapshot, h, u, v, foam, latestHistoryPoint } = params;
    const n = this.state.cellCount;
    if (h && u && v && foam && h.length === n) {
      const { zb, eta, froude, maxDepth, solidMask } = this.state;
      const g = this.config.gravityMps2;
      for (let i = 0; i < n; i++) {
        if (solidMask[i]) {
          this.state.h[i] = 0;
          this.state.u[i] = 0;
          this.state.v[i] = 0;
          this.state.hu[i] = 0;
          this.state.hv[i] = 0;
          eta[i] = zb[i];
          froude[i] = 0;
          continue;
        }
        const hi = Math.max(0, h[i]);
        const ui = u[i];
        const vi = v[i];
        this.state.h[i] = hi;
        this.state.u[i] = ui;
        this.state.v[i] = vi;
        this.state.hu[i] = hi * ui;
        this.state.hv[i] = hi * vi;
        this.state.foam[i] = foam[i];
        eta[i] = zb[i] + hi;
        if (hi > maxDepth[i]) maxDepth[i] = hi;
        const c = hi > 1e-4 ? Math.sqrt(g * hi) : 0;
        froude[i] = c > 1e-5 ? Math.hypot(ui, vi) / c : 0;
      }
    }
    this.elapsedTimeS = snapshot.elapsedTimeS;
    this.stepCount = snapshot.stepCount;
    this.lastSubsteps = snapshot.lastSubsteps;
    this.lastDtS = snapshot.lastDtS;
    this.lastSolverMs = snapshot.solverStepWallMs;
    this.maxVelocityMps = snapshot.maxVelocityMps;
    this.maxFroude = snapshot.maxFroude;
    this.lastSluiceQ = snapshot.sluiceQ_m3s;
    this.lastSpillwayQ = snapshot.spillwayQ_m3s;
    this.lastOvertopQ = snapshot.overtopQ_m3s;
    this.lastBoundaryOutflowQ = snapshot.downstreamBoundaryOutflowM3s;
    this.lastPrecipQ = snapshot.precipitationQ_m3s;
    this.lastEvapQ = snapshot.evaporationQ_m3s;
    for (let k = 0; k < this.gates.length && k < snapshot.gates.length; k++) {
      this.gates[k].currentOpeningPct = snapshot.gates[k].currentOpeningPct;
      this.gates[k].operationalState = snapshot.gates[k].operationalState;
      this.gates[k].dischargeM3s = snapshot.gates[k].dischargeM3s;
      this.gates[k].exitVelocityMps = snapshot.gates[k].exitVelocityMps;
      this.gates[k].hydraulicHeadM = snapshot.gates[k].hydraulicHeadM;
    }
    if (latestHistoryPoint) {
      const last = this.history[this.history.length - 1];
      if (!last || latestHistoryPoint.timeS > last.timeS + 1e-4) {
        this.history.push(latestHistoryPoint);
        if (this.history.length > 360) this.history.shift();
      }
    }
  }

  setGateOpeningTarget(gateId: string, pct: number, immediate = false): void {
    setGateTarget(this.gates, gateId, pct, immediate);
    this.commandRevision += 1;
  }

  setAllGatesOpeningTarget(pct: number, kindFilter?: GateKind, immediate = false): void {
    setAllGatesTarget(this.gates, pct, kindFilter, immediate);
    this.commandRevision += 1;
  }

  setGateSpeed(gateId: string, speedPctPerSec: number): void {
    const g = this.gates.find((x) => x.id === gateId);
    if (g) g.speedPctPerSec = Math.max(1, Math.min(100, speedPctPerSec));
    this.commandRevision += 1;
  }

  addVirtualGauge(label: string, x: number, z: number): VirtualGauge {
    const gauge: VirtualGauge = {
      id: `gauge_${Date.now()}_${this.gauges.length}`,
      label,
      x,
      z,
    };
    this.gauges.push(gauge);
    return gauge;
  }

  removeVirtualGauge(id: string): void {
    this.gauges = this.gauges.filter((g) => g.id !== id);
  }

  addCrossSection(label: string, x1: number, z1: number, x2: number, z2: number): CrossSectionTransect {
    const xs: CrossSectionTransect = {
      id: `xs_${Date.now()}_${this.crossSections.length}`,
      label,
      x1,
      z1,
      x2,
      z2,
    };
    this.crossSections.push(xs);
    return xs;
  }

  step(frameDtSeconds: number): HydroSimulationSnapshot {
    const clampedFrameDt = Math.max(
      0,
      Math.min(this.config.fixedStepAccumulatorMaxS, frameDtSeconds)
    );
    this.accumulatorS += clampedFrameDt;

    if (clampedFrameDt <= 0) {
      return this.getSnapshot();
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rho = computeWaterDensityKgM3(this.environment.waterTemperatureC);
    const { windForceX, windForceZ } = computeWindShearKinematic(
      this.environment.windSpeedMps,
      this.environment.windDirectionDeg,
      rho
    );

    const stepParams: ShallowWaterStepParams = {
      gravityMps2: this.config.gravityMps2,
      scheme: this.config.numericalScheme,
      spatialOrder: this.config.spatialOrder,
      epsDry: this.config.dryThresholdM,
      frictionMinDepthM: this.config.frictionMinDepthM,
      manningMultiplier: this.environment.manningMultiplier,
      coriolisF: this.config.coriolisF,
      windForceX,
      windForceZ,
      boundaries: this.boundaries,
    };

    const preset = QUALITY_PRESETS[this.config.qualityTier];
    let remaining = this.accumulatorS;
    let substeps = 0;
    let lastDt = 0;
    let accumTribVol = 0;
    let accumRainVol = 0;
    let accumEvapVol = 0;
    let accumBoundaryFlux = 0;
    let accumGateVol = 0;
    let accumSluiceQTime = 0;
    let accumSpillwayQTime = 0;
    let accumOvertopQTime = 0;

    while (remaining > 1e-6 && substeps < preset.substepsPerFrameCap) {
      const cflInfo = computeAdaptiveDt(
        this.state,
        this.config.gravityMps2,
        this.config.cflNumber,
        this.config.minTimeStepS,
        this.config.maxTimeStepS,
        this.config.dryThresholdM
      );
      const dt = Math.min(remaining, cflInfo.dt);
      lastDt = dt;
      this.maxVelocityMps = cflInfo.maxSpeedMps;
      this.maxFroude = cflInfo.maxFroude;

      stepGateActuators(this.gates, dt);

      const tribVol = injectUpstreamTributaryInflow(
        this.state,
        this.tributaryInflowM3s,
        dt
      );
      const { rainVolumeM3, evapVolumeM3 } = applyPrecipitationAndEvaporation(
        this.state,
        this.environment.rainfallMmH,
        this.environment.evaporationMmDay,
        this.environment.evaporationEnabled,
        dt,
        this.config.dryThresholdM
      );

      const gateRes = coupleGatesWithSolverGrid(
        this.state,
        this.gates,
        this.geom.damHeightM,
        this.geom.crestLengthM,
        dt,
        this.config.gravityMps2,
        rho
      );

      updateDerivedFields(this.state, this.config.dryThresholdM, true);

      const boundaryFlux = advanceSolverSubstep(
        this.state,
        dt,
        this.config.timeIntegrator,
        stepParams,
        this.workspace
      );

      accumTribVol += tribVol;
      accumRainVol += rainVolumeM3;
      accumEvapVol += evapVolumeM3;
      accumBoundaryFlux += boundaryFlux;
      accumGateVol += gateRes.transferredVolumeM3;
      accumSluiceQTime += gateRes.sluiceQ_m3s * dt;
      accumSpillwayQTime += gateRes.spillwayQ_m3s * dt;
      accumOvertopQTime += gateRes.overtopQ_m3s * dt;

      this.elapsedTimeS += dt;
      this.stepCount += 1;
      remaining -= dt;
      substeps += 1;
    }

    this.accumulatorS = remaining;
    const totalSubstepTime = clampedFrameDt - remaining;
    if (substeps > 0 && totalSubstepTime > 1e-7) {
      this.lastSluiceQ = accumSluiceQTime / totalSubstepTime;
      this.lastSpillwayQ = accumSpillwayQTime / totalSubstepTime;
      this.lastOvertopQ = accumOvertopQTime / totalSubstepTime;
      this.lastBoundaryOutflowQ = -accumBoundaryFlux / totalSubstepTime;
      this.lastPrecipQ = accumRainVol / totalSubstepTime;
      this.lastEvapQ = accumEvapVol / totalSubstepTime;

      const currTotalVol = computeTotalFluidVolumeM3(this.state);
      this.massTracker.recordStep({
        currentVolumeM3: currTotalVol,
        tributaryInflowM3: accumTribVol,
        rainfallM3: accumRainVol,
        netBoundaryFluxM3: accumBoundaryFlux,
        evaporationM3: accumEvapVol,
        gateTransferredM3: accumGateVol,
      });
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastSolverMs = t1 - t0;
    this.lastSubsteps = substeps;
    this.lastDtS = lastDt;
    this.recordHistoryIfDue(false);

    return this.getSnapshot();
  }

  computeGpuStepSubsteps(frameDtSeconds: number): {
    dtList: number[];
    dx: number;
    dz: number;
    gravityMps2: number;
    epsDry: number;
    manningMult: number;
    windForceX: number;
    windForceZ: number;
  } {
    const clamped = Math.max(0, Math.min(this.config.fixedStepAccumulatorMaxS, frameDtSeconds));
    const rho = computeWaterDensityKgM3(this.environment.waterTemperatureC);
    const { windForceX, windForceZ } = computeWindShearKinematic(
      this.environment.windSpeedMps,
      this.environment.windDirectionDeg,
      rho
    );
    const cflInfo = computeAdaptiveDt(
      this.state,
      this.config.gravityMps2,
      this.config.cflNumber,
      this.config.minTimeStepS,
      this.config.maxTimeStepS,
      this.config.dryThresholdM
    );
    // Use a slightly conservative step when GPU-resident between 8 Hz CFL refreshes
    const safeDt = Math.max(this.config.minTimeStepS, Math.min(cflInfo.dt * 0.85, 0.025));
    const preset = QUALITY_PRESETS[this.config.qualityTier];
    const dtList: number[] = [];
    let rem = clamped;
    while (rem > 1e-6 && dtList.length < preset.substepsPerFrameCap) {
      const dt = Math.min(rem, safeDt);
      dtList.push(dt);
      rem -= dt;
    }
    return {
      dtList,
      dx: this.state.spec.dx,
      dz: this.state.spec.dz,
      gravityMps2: this.config.gravityMps2,
      epsDry: this.config.dryThresholdM,
      manningMult: this.environment.manningMultiplier,
      windForceX,
      windForceZ,
    };
  }

  applyGpuOperatorSplitSync(
    gpuElapsedS: number,
    wallMs: number,
    substeps: number,
    lastDt: number
  ): HydroSimulationSnapshot {
    if (gpuElapsedS > 1e-7 && substeps > 0) {
      const rho = computeWaterDensityKgM3(this.environment.waterTemperatureC);
      const { nx, nz, dx } = this.state.spec;
      let southQ = 0;
      const southStart = (nz - 1) * nx;
      for (let i = 0; i < nx; i++) {
        if (!this.state.solidMask[southStart + i]) {
          southQ += Math.max(0, this.state.hv[southStart + i]) * dx;
        }
      }
      const accumBoundaryFlux = -southQ * gpuElapsedS;

      const splitCount = Math.max(1, Math.ceil(gpuElapsedS / 0.04));
      const splitDt = gpuElapsedS / splitCount;
      let accumTribVol = 0;
      let accumRainVol = 0;
      let accumEvapVol = 0;
      let accumGateVol = 0;
      let accumSluiceQTime = 0;
      let accumSpillwayQTime = 0;
      let accumOvertopQTime = 0;

      for (let k = 0; k < splitCount; k++) {
        stepGateActuators(this.gates, splitDt);
        accumTribVol += injectUpstreamTributaryInflow(
          this.state,
          this.tributaryInflowM3s,
          splitDt
        );
        const { rainVolumeM3, evapVolumeM3 } = applyPrecipitationAndEvaporation(
          this.state,
          this.environment.rainfallMmH,
          this.environment.evaporationMmDay,
          this.environment.evaporationEnabled,
          splitDt,
          this.config.dryThresholdM
        );
        accumRainVol += rainVolumeM3;
        accumEvapVol += evapVolumeM3;

        const gateRes = coupleGatesWithSolverGrid(
          this.state,
          this.gates,
          this.geom.damHeightM,
          this.geom.crestLengthM,
          splitDt,
          this.config.gravityMps2,
          rho
        );
        accumGateVol += gateRes.transferredVolumeM3;
        accumSluiceQTime += gateRes.sluiceQ_m3s * splitDt;
        accumSpillwayQTime += gateRes.spillwayQ_m3s * splitDt;
        accumOvertopQTime += gateRes.overtopQ_m3s * splitDt;
      }

      updateDerivedFields(this.state, this.config.dryThresholdM, true);

      let maxSpd = 0;
      let maxFr = 0;
      for (let i = 0; i < this.state.cellCount; i++) {
        if (this.state.solidMask[i] || this.state.h[i] <= this.config.dryThresholdM) continue;
        const spd = Math.hypot(this.state.u[i], this.state.v[i]);
        if (spd > maxSpd) maxSpd = spd;
        if (this.state.froude[i] > maxFr) maxFr = this.state.froude[i];
      }
      this.maxVelocityMps = maxSpd;
      this.maxFroude = maxFr;

      this.lastSluiceQ = accumSluiceQTime / gpuElapsedS;
      this.lastSpillwayQ = accumSpillwayQTime / gpuElapsedS;
      this.lastOvertopQ = accumOvertopQTime / gpuElapsedS;
      this.lastBoundaryOutflowQ = -accumBoundaryFlux / gpuElapsedS;
      this.lastPrecipQ = accumRainVol / gpuElapsedS;
      this.lastEvapQ = accumEvapVol / gpuElapsedS;

      const currTotalVol = computeTotalFluidVolumeM3(this.state);
      this.massTracker.recordStep({
        currentVolumeM3: currTotalVol,
        tributaryInflowM3: accumTribVol,
        rainfallM3: accumRainVol,
        netBoundaryFluxM3: accumBoundaryFlux,
        evaporationM3: accumEvapVol,
        gateTransferredM3: accumGateVol,
      });

      this.elapsedTimeS += gpuElapsedS;
      this.stepCount += substeps;
      this.lastSolverMs = wallMs;
      this.lastSubsteps = substeps;
      this.lastDtS = lastDt;
      this.recordHistoryIfDue(false);
    }
    return this.getSnapshot();
  }

  private recordHistoryIfDue(force: boolean): void {
    if (!force && this.elapsedTimeS - this.lastHistorySampleS < 0.25) return;
    this.lastHistorySampleS = this.elapsedTimeS;
    const snap = this.getSnapshot();
    const tailGauge = snap.gaugeReadings.find((g) => g.id === 'gauge_tailrace');
    const gateAvgOpenPct =
      this.gates.reduce((acc, g) => acc + g.currentOpeningPct, 0) /
      Math.max(1, this.gates.length);

    this.history.push({
      timeS: snap.elapsedTimeS,
      poolElevationM: snap.reservoir.meanPoolElevationM,
      tailwaterElevationM: tailGauge?.surfaceElevationM ?? 14.0,
      reservoirVolumeM3: snap.reservoir.reservoirVolumeM3,
      qInflowM3s: snap.tributaryInflowM3s + snap.precipitationQ_m3s,
      qOutflowTotalM3s: snap.outflowTotalM3s,
      qSluiceM3s: snap.sluiceQ_m3s,
      qSpillwayM3s: snap.spillwayQ_m3s,
      maxVelocityMps: snap.maxVelocityMps,
      maxFroude: snap.maxFroude,
      massErrorPct: snap.massBalance.relativeErrorPct,
      gateAvgOpenPct,
    });
    if (this.history.length > 360) {
      this.history.shift();
    }
  }

  getHistory(): TelemetryTimeSeriesPoint[] {
    return this.history;
  }

  getSnapshot(): HydroSimulationSnapshot {
    const rho = computeWaterDensityKgM3(this.environment.waterTemperatureC);
    const mu = computeDynamicViscosityPaS(this.environment.waterTemperatureC);
    const nu = computeKinematicViscosityM2s(this.environment.waterTemperatureC);

    const reservoir = evaluateGridReservoirMetrics(
      this.state,
      this.geom,
      this.config.gravityMps2,
      rho,
      this.lastSpillwayQ,
      0.0,
      this.config.dryThresholdM
    );

    const massBalance = this.massTracker.getSnapshot();
    const gaugeReadings = this.gauges.map((g) =>
      sampleVirtualGauge(this.state, g, this.config.gravityMps2)
    );
    const crossSectionReadings = this.crossSections.map((xs) =>
      measureCrossSectionDischarge(this.state, xs, this.config.gravityMps2)
    );

    const qInflowTotalM3s = this.tributaryInflowM3s + this.lastPrecipQ;
    const qOutflowTotalM3s = this.lastSluiceQ + this.lastSpillwayQ + this.lastOvertopQ;
    const sluiceGate = this.gates.find((g) => g.kind === 'low_level_sluice');
    const spillwayGates = this.gates.filter((g) => g.kind === 'spillway_radial');
    const maxSpillVel = spillwayGates.reduce((m, g) => Math.max(m, g.exitVelocityMps), 0);
    const maxSpillHead = spillwayGates.reduce((m, g) => Math.max(m, g.hydraulicHeadM), 0);

    const legacyTelemetry: HydraulicTelemetry = {
      waterElevationM: reservoir.meanPoolElevationM,
      waterDepthM: reservoir.maxDepthAtDamM,
      reservoirVolumeM3: reservoir.reservoirVolumeM3,
      capacityPct: reservoir.capacityPct,
      surfaceAreaM2: reservoir.reservoirSurfaceAreaM2,
      qInflowTotalM3s,
      qTributaryM3s: this.tributaryInflowM3s,
      qPrecipitationM3s: this.lastPrecipQ,
      qOutflowTotalM3s,
      qSluiceM3s: this.lastSluiceQ,
      qSpillwayM3s: this.lastSpillwayQ,
      qOvertopM3s: this.lastOvertopQ,
      qLossM3s: this.lastEvapQ,
      netFlowM3s: qInflowTotalM3s - qOutflowTotalM3s - this.lastEvapQ,
      sluiceJetVelocityMps: sluiceGate?.exitVelocityMps ?? 0,
      spillwayVelocityMps: maxSpillVel,
      tributaryVelocityMps: Math.max(
        1.5,
        gaugeReadings.find((g) => g.id === 'gauge_upstream')?.speedMps ?? 3.0
      ),
      hydraulicHeadM: sluiceGate?.hydraulicHeadM ?? 0,
      spillwayHeadM: maxSpillHead,
      baseHydrostaticPressureKPa: reservoir.baseHydrostaticPressureKPa,
      totalHorizontalThrustMN: reservoir.totalHorizontalThrustMN,
      overturningMomentMNm: reservoir.overturningMomentMNm,
      factorOfSafety: reservoir.factorOfSafety,
      structuralStatus: reservoir.structuralStatus,
    };

    return {
      elapsedTimeS: this.elapsedTimeS,
      stepCount: this.stepCount,
      lastSubsteps: this.lastSubsteps,
      lastDtS: this.lastDtS,
      solverStepWallMs: this.lastSolverMs,
      activeEngine: this.activeEngine,
      waterDensityKgM3: rho,
      dynamicViscosityPaS: mu,
      kinematicViscosityM2s: nu,
      maxVelocityMps: this.maxVelocityMps,
      maxFroude: this.maxFroude,
      tributaryInflowM3s: this.tributaryInflowM3s,
      precipitationQ_m3s: this.lastPrecipQ,
      evaporationQ_m3s: this.lastEvapQ,
      sluiceQ_m3s: this.lastSluiceQ,
      spillwayQ_m3s: this.lastSpillwayQ,
      overtopQ_m3s: this.lastOvertopQ,
      outflowTotalM3s: qOutflowTotalM3s,
      downstreamBoundaryOutflowM3s: this.lastBoundaryOutflowQ,
      reservoir,
      massBalance,
      gates: this.gates.map((g) => ({ ...g })),
      gaugeReadings,
      crossSectionReadings,
      legacyTelemetry,
    };
  }
}
