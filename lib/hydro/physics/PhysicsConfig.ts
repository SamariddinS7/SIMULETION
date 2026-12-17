/**
 * Centralized Hydrodynamic Physics Configuration & SI Unit System
 *
 * All physical quantities use strict SI units:
 * - Length / Elevation / Depth: meters (m)
 * - Time: seconds (s)
 * - Mass: kilograms (kg)
 * - Velocity: meters per second (m/s)
 * - Acceleration: meters per second squared (m/s²)
 * - Pressure: pascals (Pa)
 * - Density: kilograms per cubic meter (kg/m³)
 * - Discharge: cubic meters per second (m³/s)
 */

import type { DamGeometryConfig } from '@/lib/dam/physics';

export type QualityTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';
export type NumericalScheme = 'HLL' | 'HLLC';
export type SpatialOrder = 1 | 2;
export type TimeIntegrator = 'euler' | 'ssp_rk2';
export type ComputeEnginePreference = 'auto' | 'webgpu' | 'webgl2' | 'cpu-worker' | 'cpu-sync';
export type ActiveComputeEngine = 'webgpu' | 'webgl2' | 'cpu-worker' | 'cpu-sync';

export const SI_CONSTANTS = {
  GRAVITY_MPS2: 9.81,
  WATER_DENSITY_REF_KG_M3: 1000.0,
  WATER_DENSITY_20C_KG_M3: 998.207,
  DYNAMIC_VISCOSITY_20C_PA_S: 0.001002,
  KINEMATIC_VISCOSITY_20C_M2_S: 1.0038e-6,
  AIR_DENSITY_20C_KG_M3: 1.204,
  CONCRETE_DENSITY_KG_M3: 2400.0,
} as const;

/**
 * Water density rho(T) in kg/m³ using the Tanaka/Kell pure freshwater polynomial (0..45°C).
 */
export function computeWaterDensityKgM3(tempC: number): number {
  const t = Math.max(0, Math.min(45, Number.isFinite(tempC) ? tempC : 20));
  const a1 = -3.983035;
  const a2 = 301.797;
  const a3 = 522528.9;
  const a4 = 69.34881;
  const a5 = 999.97495;
  const num = (t + a1) * (t + a1) * (t + a2);
  const den = a3 * (t + a4);
  return a5 * (1 - num / den);
}

/**
 * Dynamic viscosity mu(T) in Pa·s using Vogel's empirical equation for liquid water.
 * At T = 20°C: ~0.001002 Pa·s.
 */
export function computeDynamicViscosityPaS(tempC: number): number {
  const t = Math.max(0, Math.min(45, Number.isFinite(tempC) ? tempC : 20));
  const tk = t + 273.15;
  return 2.414e-5 * Math.pow(10, 247.8 / (tk - 140.0));
}

/**
 * Kinematic viscosity nu(T) = mu(T) / rho(T) in m²/s.
 * At T = 20°C: ~1.004e-6 m²/s.
 */
export function computeKinematicViscosityM2s(tempC: number): number {
  return computeDynamicViscosityPaS(tempC) / computeWaterDensityKgM3(tempC);
}

export interface QualityPresetSpec {
  tier: QualityTier;
  nx: number;
  nz: number;
  meshSegmentsX: number;
  meshSegmentsZ: number;
  maxParticles: number;
  substepsPerFrameCap: number;
  label: string;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPresetSpec> = {
  LOW: {
    tier: 'LOW',
    nx: 64,
    nz: 96,
    meshSegmentsX: 64,
    meshSegmentsZ: 96,
    maxParticles: 180,
    substepsPerFrameCap: 8,
    label: 'Low (64×96 Grid)',
  },
  MEDIUM: {
    tier: 'MEDIUM',
    nx: 96,
    nz: 144,
    meshSegmentsX: 96,
    meshSegmentsZ: 144,
    maxParticles: 420,
    substepsPerFrameCap: 12,
    label: 'Medium (96×144 Grid)',
  },
  HIGH: {
    tier: 'HIGH',
    nx: 128,
    nz: 192,
    meshSegmentsX: 128,
    meshSegmentsZ: 192,
    maxParticles: 900,
    substepsPerFrameCap: 16,
    label: 'High (128×192 Grid)',
  },
  ULTRA: {
    tier: 'ULTRA',
    nx: 192,
    nz: 288,
    meshSegmentsX: 192,
    meshSegmentsZ: 288,
    maxParticles: 1800,
    substepsPerFrameCap: 24,
    label: 'Ultra (192×288 Grid)',
  },
};

/**
 * Dedicated Canyon Studio Dam geometry in exact canyon world meters.
 * Canyon bed: y = 8..12m near dam (z = 0), crest deck y = 80m, spillway lip y = 64m.
 */
export const CANYON_DAM_GEOMETRY: DamGeometryConfig = {
  damHeightM: 80.0,
  bedrockElevationM: 8.0,
  crestLengthM: 170.0,
  spillwayCrestM: 64.0,
  spillwayBays: 3,
  bayWidthM: 14.0,
  sluiceElevationM: 18.0,
  sluiceWidthM: 8.2,
  sluiceHeightM: 9.0,
  maxCapacityM3: 18_000_000.0,
};

export interface EnvironmentState {
  windSpeedMps: number;
  windDirectionDeg: number; // 0 = +Z downstream, 90 = +X right bank
  airTemperatureC: number;
  waterTemperatureC: number;
  rainfallMmH: number;
  evaporationEnabled: boolean;
  evaporationMmDay: number;
  turbidity: number; // 0 .. 1
  manningMultiplier: number; // 0.5 .. 2.0
}

export const DEFAULT_ENVIRONMENT_STATE: EnvironmentState = {
  windSpeedMps: 4.5,
  windDirectionDeg: 25.0,
  airTemperatureC: 14.0,
  waterTemperatureC: 11.5,
  rainfallMmH: 8.0,
  evaporationEnabled: true,
  evaporationMmDay: 3.2,
  turbidity: 0.22,
  manningMultiplier: 1.0,
};

export interface HydroVisualizationFlags {
  showWaterSurface: boolean;
  showVelocityVectors: boolean;
  showFlowParticles: boolean;
  showFoam: boolean;
  showBubbles: boolean;
  enableReflection: boolean;
  enableRefraction: boolean;
  underwaterCameraMode: boolean;
  showDepthHeatmap: boolean;
  showVelocityHeatmap: boolean;
}

export const DEFAULT_VISUALIZATION_FLAGS: HydroVisualizationFlags = {
  showWaterSurface: true,
  showVelocityVectors: false,
  showFlowParticles: true,
  showFoam: true,
  showBubbles: true,
  enableReflection: true,
  enableRefraction: true,
  underwaterCameraMode: false,
  showDepthHeatmap: false,
  showVelocityHeatmap: false,
};

export interface HydroPhysicsConfig {
  gravityMps2: number;
  waterTemperatureC: number;
  referenceDensityKgM3: number;
  cflNumber: number;
  dryThresholdM: number;
  frictionMinDepthM: number;
  maxTimeStepS: number;
  minTimeStepS: number;
  fixedStepAccumulatorMaxS: number;
  numericalScheme: NumericalScheme;
  spatialOrder: SpatialOrder;
  timeIntegrator: TimeIntegrator;
  qualityTier: QualityTier;
  enginePreference: ComputeEnginePreference;
  coriolisF: number;
}

export const DEFAULT_PHYSICS_CONFIG: HydroPhysicsConfig = {
  gravityMps2: SI_CONSTANTS.GRAVITY_MPS2,
  waterTemperatureC: 20.0,
  referenceDensityKgM3: SI_CONSTANTS.WATER_DENSITY_20C_KG_M3,
  cflNumber: 0.45,
  dryThresholdM: 1e-4,
  frictionMinDepthM: 5e-3,
  maxTimeStepS: 0.12,
  minTimeStepS: 1e-4,
  fixedStepAccumulatorMaxS: 0.25,
  numericalScheme: 'HLLC',
  spatialOrder: 2,
  timeIntegrator: 'ssp_rk2',
  qualityTier: 'MEDIUM',
  enginePreference: 'auto',
  coriolisF: 0,
};

export interface ParameterAssumptionEntry {
  parameter: string;
  value: string;
  classification: 'measured_terrain' | 'physical_constant' | 'engineering_assumption';
  notes: string;
}

export const HYDRO_PARAMETER_REGISTRY: ParameterAssumptionEntry[] = [
  {
    parameter: 'Gravitational acceleration (g)',
    value: '9.81 m/s²',
    classification: 'physical_constant',
    notes: 'Standard terrestrial gravitational acceleration.',
  },
  {
    parameter: 'Freshwater density rho(T) & viscosity nu(T)',
    value: '998.2 kg/m³, 1.004e-6 m²/s at 20°C',
    classification: 'physical_constant',
    notes: 'Computed dynamically from Tanaka-Kell density and Vogel viscosity laws.',
  },
  {
    parameter: 'Canyon & Riverbed Geometry (zb)',
    value: '460m × 720m DEM sampled from terrain heightfield',
    classification: 'measured_terrain',
    notes: 'Sampled directly from getCanyonElevation(x, z).',
  },
  {
    parameter: 'Manning Roughness Coefficients (n)',
    value: '0.014 (concrete) to 0.110 (dense forest)',
    classification: 'engineering_assumption',
    notes: 'Standard Chow (1959) open-channel hydraulics literature ranges.',
  },
  {
    parameter: 'Sluice Orifice & Ogee Spillway Coefficients (Cd, Cw)',
    value: 'Cd = 0.68 (sluice), 0.65 (radial lip), Cw = 2.18 (ogee)',
    classification: 'engineering_assumption',
    notes: 'Provisional standard concrete hydraulic structure discharge coefficients.',
  },
  {
    parameter: 'Catchment Storm Runoff Factor',
    value: '0.65 (steep alpine granite/scree)',
    classification: 'engineering_assumption',
    notes: 'Direct grid rainfall adds 100% locally; upstream catchment runoff uses 0.65.',
  },
];
