/**
 * Reservoir Grid Integrator & Dam Structural Stability Evaluator
 */

import { DamGeometryConfig, HydraulicTelemetry } from '@/lib/dam/physics';
import { SI_CONSTANTS } from './PhysicsConfig';
import { cellCenterZ } from './WaterGrid';
import { WaterFieldState } from './WaterState';

export interface ReservoirMetrics {
  reservoirVolumeM3: number;
  downstreamVolumeM3: number;
  totalDomainVolumeM3: number;
  reservoirSurfaceAreaM2: number;
  downstreamSurfaceAreaM2: number;
  meanPoolElevationM: number;
  maxDepthAtDamM: number;
  capacityPct: number;
  baseHydrostaticPressureKPa: number;
  totalHorizontalThrustMN: number;
  overturningMomentMNm: number;
  factorOfSafety: number;
  structuralStatus: HydraulicTelemetry['structuralStatus'];
}

export function evaluateGridReservoirMetrics(
  state: WaterFieldState,
  geom: DamGeometryConfig,
  gravityMps2: number,
  waterDensityKgM3: number,
  spillwayQ_m3s: number,
  overtopQ_m3s: number,
  epsDry = 1e-4
): ReservoirMetrics {
  const { spec, zb, h, solidMask } = state;
  const nx = spec.nx;
  const nz = spec.nz;
  const area = spec.cellAreaM2;

  let resVol = 0;
  let downVol = 0;
  let resArea = 0;
  let downArea = 0;
  let forebayEtaWeighted = 0;
  let forebayAreaWeight = 0;
  let maxDepthDam = 0;

  for (let j = 0; j < nz; j++) {
    const z = cellCenterZ(spec, j);
    const isUpstream = z < 0;
    const isForebay = z >= -60 && z < -8;

    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      if (solidMask[idx]) continue;
      const hi = h[idx];
      if (hi <= epsDry) continue;

      if (isUpstream) {
        resVol += hi * area;
        resArea += area;
        if (isForebay) {
          forebayEtaWeighted += (zb[idx] + hi) * hi;
          forebayAreaWeight += hi;
          if (hi > maxDepthDam) maxDepthDam = hi;
        }
      } else {
        downVol += hi * area;
        downArea += area;
      }
    }
  }

  let meanPoolEta = geom.bedrockElevationM;
  if (forebayAreaWeight > 1e-3) {
    meanPoolEta = forebayEtaWeighted / forebayAreaWeight;
  } else if (resArea > 0) {
    meanPoolEta = geom.bedrockElevationM + resVol / resArea;
  }

  const headHeight = Math.max(0, meanPoolEta - geom.bedrockElevationM);
  const basePressurePa = waterDensityKgM3 * gravityMps2 * headHeight;
  const thrustN = 0.5 * waterDensityKgM3 * gravityMps2 * headHeight * headHeight * geom.crestLengthM;
  const thrustMN = thrustN / 1e6;
  const overturningMNm = thrustMN * (headHeight / 3.0);

  const heightRatio = Math.max(1.0, geom.damHeightM / 86.0);
  const baseWidthM = 56.0 * (0.96 * heightRatio);
  const crestWidthM = 14.0 + 4.0 * (heightRatio - 1.0);
  const damAreaM2 = 0.5 * (baseWidthM + crestWidthM) * geom.damHeightM;
  const concreteWeightMN =
    (damAreaM2 * geom.crestLengthM * SI_CONSTANTS.CONCRETE_DENSITY_KG_M3 * gravityMps2) / 1e6;
  const resistingMNm = concreteWeightMN * (32.0 * (0.95 * heightRatio));
  const factorOfSafety = overturningMNm > 0.01 ? Math.max(0.1, resistingMNm / overturningMNm) : 99.0;

  const capacityPct = (resVol / geom.maxCapacityM3) * 100.0;
  let structuralStatus: HydraulicTelemetry['structuralStatus'] = 'NOMINAL';
  if (meanPoolEta >= geom.damHeightM || overtopQ_m3s > 1.0) {
    structuralStatus = 'CRITICAL_OVERTOPPING';
  } else if (capacityPct >= 95.0 || meanPoolEta >= geom.damHeightM - 4.0) {
    structuralStatus = 'WARNING_FLOOD';
  } else if (spillwayQ_m3s > 25.0) {
    structuralStatus = 'HIGH_SPILL';
  } else if (capacityPct >= 82.0 || meanPoolEta >= geom.spillwayCrestM) {
    structuralStatus = 'ELEVATED';
  }

  return {
    reservoirVolumeM3: resVol,
    downstreamVolumeM3: downVol,
    totalDomainVolumeM3: resVol + downVol,
    reservoirSurfaceAreaM2: resArea,
    downstreamSurfaceAreaM2: downArea,
    meanPoolElevationM: meanPoolEta,
    maxDepthAtDamM: maxDepthDam,
    capacityPct,
    baseHydrostaticPressureKPa: basePressurePa / 1000.0,
    totalHorizontalThrustMN: thrustMN,
    overturningMomentMNm: overturningMNm,
    factorOfSafety,
    structuralStatus,
  };
}
