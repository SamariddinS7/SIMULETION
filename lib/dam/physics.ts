/**
 * Hydrological Physics & Dam Hydraulics Simulation Engine
 *
 * Implements real-world fluid dynamics and structural calculations:
 * 1. Conservation of Mass / Water Balance: dV/dt = Q_in - Q_out - Q_loss
 * 2. Bathymetry Storage-Elevation Curve: V(h) and dynamic inverse h(V)
 * 3. Hydraulic Structures:
 *    - Ogee crest spillway (weir flow Q = C * L * H^(3/2))
 *    - Low-level high-pressure sluice conduit (orifice flow Q = Cd * A * sqrt(2*g*H))
 *    - Emergency crest overtopping
 * 4. Hydrostatic Pressure and Structural Stability:
 *    - Base pressure P = rho * g * h
 *    - Total thrust force F_H = 0.5 * rho * g * h^2 * W
 *    - Factor of Safety (FOS) against overturning
 */

export interface DamGeometryConfig {
  damHeightM: number;          // Crest elevation (e.g. 80.0 m)
  bedrockElevationM: number;   // Reservoir base (e.g. 0.0 m)
  crestLengthM: number;        // Dam width along crest (e.g. 150.0 m)
  spillwayCrestM: number;      // Spillway crest elevation (e.g. 64.0 m)
  spillwayBays: number;        // Number of radial gate bays (3 bays)
  bayWidthM: number;           // Width of each bay (e.g. 12.0 m)
  sluiceElevationM: number;    // Centerline of bottom outlet (e.g. 20.0 m)
  sluiceWidthM: number;        // Sluice width (e.g. 7.5 m)
  sluiceHeightM: number;       // Sluice height (e.g. 8.5 m)
  maxCapacityM3: number;       // Max design capacity before overtop (e.g. 65,000,000 m3)
}

export const DEFAULT_DAM_GEOMETRY: DamGeometryConfig = {
  damHeightM: 172.0,
  bedrockElevationM: 346.0,
  crestLengthM: 380.0,
  spillwayCrestM: 158.0, // Depth at spillway lip: 346 + 158 = 504.0m elevation
  spillwayBays: 3,
  bayWidthM: 32.0,
  sluiceElevationM: 16.0, // Depth at bottom sluice: 346 + 16 = 362.0m elevation
  sluiceWidthM: 16.0,
  sluiceHeightM: 14.0,
  maxCapacityM3: 185000000.0, // 185 Million m3
};

export type HydrologicalScenarioId =
  | 'normal'
  | 'heavy_rain'
  | 'monsoon'
  | 'tsunami'
  | 'landslide';

export interface HydrologicalScenarioPreset {
  id: HydrologicalScenarioId;
  labelUz: string;
  descriptionUz: string;
  targetDepthM: number;
  waveAmplitudeM: number;
  inputs: Pick<
    HydraulicInputParams,
    'tributaryInflowM3s' | 'rainIntensityMmH' | 'sluiceGateOpenPct' | 'spillwayGateOpenPct'
  >;
}

export const HYDROLOGICAL_SCENARIO_PRESETS: Record<
  HydrologicalScenarioId,
  HydrologicalScenarioPreset
> = {
  normal: {
    id: 'normal',
    labelUz: 'Normal Holat',
    descriptionUz: "Barqaror 124m suv sathi (2x bazaviy balandlik)",
    targetDepthM: 124.0,
    waveAmplitudeM: 0.25,
    inputs: {
      tributaryInflowM3s: 580.0,
      rainIntensityMmH: 10.0,
      sluiceGateOpenPct: 9.0,
      spillwayGateOpenPct: 0.0,
    },
  },
  heavy_rain: {
    id: 'heavy_rain',
    labelUz: "Tez Yomg'ir",
    descriptionUz: "Kuchli jala oqimi, sath 142m gacha ko'tariladi",
    targetDepthM: 142.0,
    waveAmplitudeM: 0.65,
    inputs: {
      tributaryInflowM3s: 1120.0,
      rainIntensityMmH: 85.0,
      sluiceGateOpenPct: 22.0,
      spillwayGateOpenPct: 0.0,
    },
  },
  monsoon: {
    id: 'monsoon',
    labelUz: 'Musson',
    descriptionUz: "Uzoq davom etuvchi musson yomg'irlari, sath 158m",
    targetDepthM: 158.0,
    waveAmplitudeM: 1.25,
    inputs: {
      tributaryInflowM3s: 1680.0,
      rainIntensityMmH: 110.0,
      sluiceGateOpenPct: 40.0,
      spillwayGateOpenPct: 35.0,
    },
  },
  tsunami: {
    id: 'tsunami',
    labelUz: 'Sunami',
    descriptionUz: "Keskin seysmik to'lqin, sath 168m va baland zarb to'lqini",
    targetDepthM: 168.0,
    waveAmplitudeM: 5.8,
    inputs: {
      tributaryInflowM3s: 1950.0,
      rainIntensityMmH: 30.0,
      sluiceGateOpenPct: 35.0,
      spillwayGateOpenPct: 60.0,
    },
  },
  landslide: {
    id: 'landslide',
    labelUz: "Tog' Ko'chkisi",
    descriptionUz: "Tog' ko'chkisi suvga tushib to'g'onni oshiradi (175m)",
    targetDepthM: 175.0,
    waveAmplitudeM: 7.2,
    inputs: {
      tributaryInflowM3s: 2400.0,
      rainIntensityMmH: 25.0,
      sluiceGateOpenPct: 30.0,
      spillwayGateOpenPct: 85.0,
    },
  },
};

export interface HydraulicInputParams {
  tributaryInflowM3s: number;    // River tributary inflow (m3/s)
  rainIntensityMmH: number;      // Precipitation intensity (mm/h)
  catchmentAreaKm2: number;      // Upstream drainage basin (e.g. 350 km2)
  sluiceGateOpenPct: number;     // Low-level conduit gate opening (0 - 100%)
  spillwayGateOpenPct: number;   // Radial crest gates opening (0 - 100%)
  evaporationRateMmD: number;    // Evaporation loss (mm/day)
}

export const DEFAULT_HYDRAULIC_INPUTS: HydraulicInputParams = {
  tributaryInflowM3s: 580.0,
  rainIntensityMmH: 10.0,
  catchmentAreaKm2: 320.0,
  sluiceGateOpenPct: 9.0,        // Steady bottom outlet discharge balancing 124m doubled pool
  spillwayGateOpenPct: 0.0,      // Radial crest gates dry & holding reservoir behind dam
  evaporationRateMmD: 3.5,
};

export interface HydraulicTelemetry {
  waterElevationM: number;       // Water surface height (m)
  waterDepthM: number;           // Depth above bedrock (m)
  reservoirVolumeM3: number;     // Current storage (m3)
  capacityPct: number;           // Volume / Max Capacity * 100%
  surfaceAreaM2: number;         // Lake surface area (m2)
  
  // Flow balance
  qInflowTotalM3s: number;       // Total inflow (m3/s)
  qTributaryM3s: number;         // Tributary inflow (m3/s)
  qPrecipitationM3s: number;     // Rain runoff inflow (m3/s)
  qOutflowTotalM3s: number;      // Total discharge (m3/s)
  qSluiceM3s: number;            // Bottom sluice chute discharge (m3/s)
  qSpillwayM3s: number;          // Crest radial gates discharge (m3/s)
  qOvertopM3s: number;           // Emergency overtopping discharge (m3/s)
  qLossM3s: number;              // Evaporation and seepage (m3/s)
  netFlowM3s: number;            // dV/dt (m3/s)
  
  // Velocities & Hydraulics
  sluiceJetVelocityMps: number;  // Velocity of water exiting sluice (m/s)
  spillwayVelocityMps: number;   // Velocity of flow over crest (m/s)
  tributaryVelocityMps: number;  // Flow velocity at upstream creek rapids (m/s)
  hydraulicHeadM: number;        // Head above sluice center (m)
  spillwayHeadM: number;         // Head above spillway crest (m)
  
  // Structural physics
  baseHydrostaticPressureKPa: number; // Pressure at base (kPa)
  totalHorizontalThrustMN: number;    // Total hydrostatic force on dam (MegaNewtons)
  overturningMomentMNm: number;       // Overturning moment (MN * m)
  factorOfSafety: number;             // Resistance / Overturning ratio
  structuralStatus: 'NOMINAL' | 'ELEVATED' | 'HIGH_SPILL' | 'WARNING_FLOOD' | 'CRITICAL_OVERTOPPING';
}

// Physical constants
const G = 9.80665;              // Gravitational acceleration (m/s2)
const WATER_DENSITY_KG_M3 = 1000.0; // Clean mountain water density (kg/m3)
const CONCRETE_DENSITY_KG_M3 = 2400.0; // Reinforced concrete density (kg/m3)

/**
 * Calculates lake surface area as a function of water depth h.
 * Modeled based on the V-shaped mountain canyon bathymetry:
 * A(h) = A_min + k * h^1.35
 */
export function calculateLakeSurfaceArea(depthM: number): number {
  if (depthM <= 0) return 1000.0;
  const A_min = 25000.0; // 25,000 m2 minimum channel floor
  // At depth 70m: surface area is ~1.25 million m2 (~1.25 km2)
  const k = 3850.0;
  return A_min + k * Math.pow(depthM, 1.35);
}

/**
 * Calculates reservoir volume V given water depth h above bedrock.
 * Integral of A(y) from 0 to h:
 * V(h) = A_min * h + (k / 2.35) * h^2.35
 */
export function calculateReservoirVolume(depthM: number): number {
  if (depthM <= 0) return 0;
  const A_min = 25000.0;
  const k = 3850.0;
  return A_min * depthM + (k / 2.35) * Math.pow(depthM, 2.35);
}

/**
 * Inverse lookup: determines water depth h (m) for a given storage volume V (m3).
 * Uses Newton-Raphson iteration with bisection fallback for rapid, exact convergence.
 */
export function calculateDepthFromVolume(volumeM3: number): number {
  if (!Number.isFinite(volumeM3) || volumeM3 <= 0) return 0;

  // Initial estimate
  let h = Math.min(240, Math.pow(volumeM3 / 1638.0, 1.0 / 2.35));
  let low = 0.0;
  let high = 260.0;

  for (let iter = 0; iter < 16; iter++) {
    const vCurrent = calculateReservoirVolume(h);
    const diff = vCurrent - volumeM3;
    if (Math.abs(diff) < 0.5) break;

    // Derivative dV/dh is surface area A(h)
    const area = calculateLakeSurfaceArea(h);
    const step = diff / area;

    // Bracket update
    if (diff > 0) high = Math.min(high, h);
    else low = Math.max(low, h);

    let nextH = h - step;
    if (nextH <= low || nextH >= high) {
      nextH = 0.5 * (low + high);
    }
    h = nextH;
  }

  return Math.max(0, h);
}

/**
 * Calculates low-level sluice orifice discharge Q_sluice (m3/s) and exit velocity (m/s)
 * Equation: Q = C_d * A * sqrt(2 * g * H)
 */
export function calculateSluiceDischarge(
  waterDepthM: number,
  geom: DamGeometryConfig,
  openPct: number
): { qM3s: number; velocityMps: number; headM: number } {
  const openFrac = Math.max(0, Math.min(1, openPct / 100.0));
  if (openFrac <= 0.001 || waterDepthM <= geom.sluiceElevationM) {
    return { qM3s: 0, velocityMps: 0, headM: 0 };
  }

  // Net pressure head at center of orifice
  const headM = Math.max(0, waterDepthM - geom.sluiceElevationM);
  // Velocity via Torricelli's Law: v = sqrt(2 * g * H)
  const theoreticalVelocity = Math.sqrt(2 * G * headM);
  const dischargeCoeff = 0.68; // Discharge coefficient for flared rectangular conduit
  const actualVelocity = theoreticalVelocity * 0.94; // Velocity coefficient Cv

  const effectiveArea = geom.sluiceWidthM * (geom.sluiceHeightM * openFrac);
  const qM3s = dischargeCoeff * effectiveArea * theoreticalVelocity;

  return {
    qM3s: Math.max(0, qM3s),
    velocityMps: Math.max(0, actualVelocity),
    headM,
  };
}

/**
 * Calculates crest spillway weir discharge Q_spillway (m3/s) across radial gates
 * Equation: Q = C_w * L_eff * H^(3/2)
 * When gates are partially open, transitions to gated orifice flow.
 */
export function calculateSpillwayDischarge(
  waterDepthM: number,
  geom: DamGeometryConfig,
  openPct: number
): { qM3s: number; velocityMps: number; headM: number } {
  if (waterDepthM <= geom.spillwayCrestM) {
    return { qM3s: 0, velocityMps: 0, headM: 0 };
  }

  const headM = waterDepthM - geom.spillwayCrestM;
  const totalWidth = geom.spillwayBays * geom.bayWidthM;
  const openFrac = Math.max(0, Math.min(1, openPct / 100.0));

  if (openFrac <= 0.001) {
    return { qM3s: 0, velocityMps: 0, headM };
  }

  // Ogee crest weir coefficient
  const Cw = 2.18;
  const maxGateOpeningM = 12.0;
  const currentGateOpeningM = maxGateOpeningM * openFrac;

  let qM3s = 0;
  let vel = 0;

  if (headM <= currentGateOpeningM) {
    // Free weir flow over the curved crest
    qM3s = Cw * totalWidth * Math.pow(headM, 1.5);
    vel = Math.sqrt(2 * G * headM);
  } else {
    // Submerged/throttled orifice flow under radial gate lip
    const Cd = 0.65;
    const gateArea = totalWidth * currentGateOpeningM;
    const effHead = Math.max(0.1, headM - 0.5 * currentGateOpeningM);
    qM3s = Cd * gateArea * Math.sqrt(2 * G * effHead);
    vel = Math.sqrt(2 * G * effHead);
  }

  return {
    qM3s: Math.max(0, qM3s),
    velocityMps: Math.max(0, vel),
    headM,
  };
}

/**
 * Emergency overtopping discharge if water rises above the concrete road crest
 */
export function calculateOvertoppingDischarge(
  waterDepthM: number,
  geom: DamGeometryConfig
): { qM3s: number; headM: number } {
  if (waterDepthM <= geom.damHeightM) {
    return { qM3s: 0, headM: 0 };
  }
  const headM = waterDepthM - geom.damHeightM;
  // Broad-crested roadway overflow: Q = 1.7 * L * H^(1.5)
  const qM3s = 1.7 * geom.crestLengthM * Math.pow(headM, 1.5);
  return { qM3s, headM };
}

/**
 * Computes structural loads, hydrostatic thrust, and factor of safety against overturning
 */
export function calculateStructuralStability(
  waterDepthM: number,
  geom: DamGeometryConfig
): {
  baseHydrostaticPressureKPa: number;
  totalHorizontalThrustMN: number;
  overturningMomentMNm: number;
  factorOfSafety: number;
} {
  // Pressure at dam base: P = rho * g * h
  const basePressurePa = WATER_DENSITY_KG_M3 * G * waterDepthM;
  const baseHydrostaticPressureKPa = basePressurePa / 1000.0;

  // Total hydrostatic thrust: F_H = 0.5 * rho * g * h^2 * W
  const thrustN = 0.5 * WATER_DENSITY_KG_M3 * G * Math.pow(waterDepthM, 2) * geom.crestLengthM;
  const totalHorizontalThrustMN = thrustN / 1e6;

  // Hydrostatic resultant acts at h / 3 above base
  const momentArmM = waterDepthM / 3.0;
  const overturningMomentMNm = totalHorizontalThrustMN * momentArmM;

  // Dam concrete self-weight and stabilizing moment scaled to dam structural height
  const heightRatio = Math.max(1.0, geom.damHeightM / 86.0);
  const baseWidthM = 56.0 * (0.96 * heightRatio);
  const crestWidthM = 14.0 + 4.0 * (heightRatio - 1.0);
  const damAreaM2 = 0.5 * (baseWidthM + crestWidthM) * geom.damHeightM;
  const concreteVolumeM3 = damAreaM2 * geom.crestLengthM;
  const concreteMassKg = concreteVolumeM3 * CONCRETE_DENSITY_KG_M3;
  const concreteWeightN = concreteMassKg * G;
  const concreteWeightMN = concreteWeightN / 1e6;

  // Center of gravity distance from downstream toe
  const stabilizingMomentArmM = 32.0 * (0.95 * heightRatio);
  const resistingMomentMNm = concreteWeightMN * stabilizingMomentArmM;

  const factorOfSafety = overturningMomentMNm > 0.01 
    ? resistingMomentMNm / overturningMomentMNm 
    : 99.0;

  return {
    baseHydrostaticPressureKPa,
    totalHorizontalThrustMN,
    overturningMomentMNm,
    factorOfSafety: Math.max(0.1, factorOfSafety),
  };
}

/**
 * Evaluates the full hydraulic state and telemetry
 */
export function evaluateHydraulicTelemetry(
  waterVolumeM3: number,
  inputs: HydraulicInputParams,
  geom: DamGeometryConfig = DEFAULT_DAM_GEOMETRY
): HydraulicTelemetry {
  const depthM = calculateDepthFromVolume(waterVolumeM3);
  const surfaceAreaM2 = calculateLakeSurfaceArea(depthM);
  const capacityPct = (waterVolumeM3 / geom.maxCapacityM3) * 100.0;

  // Inflow components
  // Catchment precipitation runoff: Q_rain = (intensity mm/h / 3.6e6) * Area (m2) * runoff_coeff
  const runoffCoeff = 0.65; // Alpine mountain granite steep terrain
  const qPrecipM3s = (inputs.rainIntensityMmH / 3600000.0) * (inputs.catchmentAreaKm2 * 1e6) * runoffCoeff;
  const qTributaryM3s = inputs.tributaryInflowM3s;
  const qInflowTotalM3s = qTributaryM3s + qPrecipM3s;

  // Outflow components
  const sluice = calculateSluiceDischarge(depthM, geom, inputs.sluiceGateOpenPct);
  const spillway = calculateSpillwayDischarge(depthM, geom, inputs.spillwayGateOpenPct);
  const overtop = calculateOvertoppingDischarge(depthM, geom);
  
  // Evaporation & seepage loss
  const qLossM3s = (inputs.evaporationRateMmD / 86400000.0) * surfaceAreaM2 + 0.5; // +0.5 m3/s seepage
  
  const qOutflowTotalM3s = sluice.qM3s + spillway.qM3s + overtop.qM3s;
  const netFlowM3s = qInflowTotalM3s - qOutflowTotalM3s - qLossM3s;

  // Tributary inflow stream velocity in mountain gorge
  // Modeled as steep bedrock channel: v ~ Q^(0.4)
  const tributaryVelocityMps = Math.min(14.0, Math.max(2.5, 1.8 * Math.pow(Math.max(1, qInflowTotalM3s), 0.28)));

  // Structural physics
  const structural = calculateStructuralStability(depthM, geom);

  // Status classification
  let structuralStatus: HydraulicTelemetry['structuralStatus'] = 'NOMINAL';
  if (depthM >= geom.damHeightM) {
    structuralStatus = 'CRITICAL_OVERTOPPING';
  } else if (capacityPct >= 95.0) {
    structuralStatus = 'WARNING_FLOOD';
  } else if (spillway.qM3s > 50.0) {
    structuralStatus = 'HIGH_SPILL';
  } else if (capacityPct >= 85.0) {
    structuralStatus = 'ELEVATED';
  }

  return {
    waterElevationM: depthM + geom.bedrockElevationM,
    waterDepthM: depthM,
    reservoirVolumeM3: waterVolumeM3,
    capacityPct,
    surfaceAreaM2,
    
    qInflowTotalM3s,
    qTributaryM3s,
    qPrecipitationM3s: qPrecipM3s,
    qOutflowTotalM3s,
    qSluiceM3s: sluice.qM3s,
    qSpillwayM3s: spillway.qM3s,
    qOvertopM3s: overtop.qM3s,
    qLossM3s,
    netFlowM3s,
    
    sluiceJetVelocityMps: sluice.velocityMps,
    spillwayVelocityMps: spillway.velocityMps,
    tributaryVelocityMps,
    hydraulicHeadM: sluice.headM,
    spillwayHeadM: spillway.headM,
    
    baseHydrostaticPressureKPa: structural.baseHydrostaticPressureKPa,
    totalHorizontalThrustMN: structural.totalHorizontalThrustMN,
    overturningMomentMNm: structural.overturningMomentMNm,
    factorOfSafety: structural.factorOfSafety,
    structuralStatus,
  };
}

/**
 * Integrates one simulation timestep dt (seconds) using substepped 4th-order Runge-Kutta (RK4)
 * for conservation of mass and numerical stability across spillway/overtopping thresholds:
 * dV/dt = Q_in - Q_out(V) - Q_loss(V)
 */
export function stepReservoirSimulation(
  currentVolumeM3: number,
  inputs: HydraulicInputParams,
  dtSeconds: number,
  geom: DamGeometryConfig = DEFAULT_DAM_GEOMETRY
): { nextVolumeM3: number; telemetry: HydraulicTelemetry } {
  const safeVol = Number.isFinite(currentVolumeM3) ? Math.max(0, currentVolumeM3) : 0;
  const safeDt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
  if (safeDt === 0) {
    return {
      nextVolumeM3: safeVol,
      telemetry: evaluateHydraulicTelemetry(safeVol, inputs, geom),
    };
  }

  const runoff = (inputs.rainIntensityMmH / 3600000.0) * (inputs.catchmentAreaKm2 * 1e6) * 0.65;
  const qIn = inputs.tributaryInflowM3s + runoff;

  // Rate evaluation function dV/dt at any test volume V
  const evalDerivative = (vTest: number): number => {
    const vClamped = Math.max(0, vTest);
    const d = calculateDepthFromVolume(vClamped);
    const area = calculateLakeSurfaceArea(d);

    const qSluice = calculateSluiceDischarge(d, geom, inputs.sluiceGateOpenPct).qM3s;
    const qSpillway = calculateSpillwayDischarge(d, geom, inputs.spillwayGateOpenPct).qM3s;
    const qOvertop = calculateOvertoppingDischarge(d, geom).qM3s;
    const qLoss = (inputs.evaporationRateMmD / 86400000.0) * area + 0.5;

    return qIn - (qSluice + qSpillway + qOvertop) - qLoss;
  };

  const MAX_SUBSTEP_S = 2.0;
  const substeps = Math.max(1, Math.min(120, Math.ceil(safeDt / MAX_SUBSTEP_S)));
  const hDt = safeDt / substeps;
  let vol = safeVol;

  for (let s = 0; s < substeps; s++) {
    const k1 = evalDerivative(vol);
    const k2 = evalDerivative(vol + 0.5 * hDt * k1);
    const k3 = evalDerivative(vol + 0.5 * hDt * k2);
    const k4 = evalDerivative(vol + hDt * k3);
    const deltaV = (hDt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
    vol = Math.max(0, vol + deltaV);
  }

  const telemetry = evaluateHydraulicTelemetry(vol, inputs, geom);
  return { nextVolumeM3: vol, telemetry };
}

/**
 * Bidirectional ("Teskari") Hydrological Scenario integrator:
 * Combines RK4 mass balance with dynamic intake/spillway governor regulation so switching between
 * any two scenarios (e.g. Normal <-> Heavy Rain <-> Monsoon <-> Tsunami <-> Landslide)
 * smoothly raises OR drains the reservoir to that scenario's distinct equilibrium level.
 */
export function stepHydrologicalScenarioSimulation(
  currentVolumeM3: number,
  mode: HydrologicalScenarioId,
  inputs: HydraulicInputParams,
  dtSeconds: number,
  geom: DamGeometryConfig = DEFAULT_DAM_GEOMETRY,
  allowGovernor = true
): { nextVolumeM3: number; telemetry: HydraulicTelemetry } {
  const base = stepReservoirSimulation(currentVolumeM3, inputs, dtSeconds, geom);
  if (!allowGovernor || dtSeconds <= 0) {
    return base;
  }

  const preset = HYDROLOGICAL_SCENARIO_PRESETS[mode];
  const targetVolumeM3 = calculateReservoirVolume(preset.targetDepthM);
  const diff = targetVolumeM3 - base.nextVolumeM3;
  if (Math.abs(diff) < 1000) {
    return base;
  }

  // Smooth exponential convergence rate (bidirectional rise or drainage)
  const rate = mode === 'tsunami' || mode === 'landslide' ? 0.032 : 0.018;
  const blend = 1 - Math.exp(-dtSeconds * rate);
  const adjustedVol = Math.max(0, base.nextVolumeM3 + diff * blend);
  return {
    nextVolumeM3: adjustedVol,
    telemetry: evaluateHydraulicTelemetry(adjustedVol, inputs, geom),
  };
}
