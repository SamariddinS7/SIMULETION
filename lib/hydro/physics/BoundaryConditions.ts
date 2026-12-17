/**
 * Hydrodynamic Domain Boundaries, Inflow Hydrographs, Precipitation & Evaporation
 */

import { cellCenterX, cellCenterZ } from './WaterGrid';
import { WaterFieldState } from './WaterState';

export type BoundaryEdgeKind = 'closed_wall' | 'free_outflow';

export interface DomainBoundaryConfig {
  west: BoundaryEdgeKind;
  east: BoundaryEdgeKind;
  north: BoundaryEdgeKind;
  south: BoundaryEdgeKind;
}

export const DEFAULT_CANYON_BOUNDARIES: DomainBoundaryConfig = {
  west: 'closed_wall',
  east: 'closed_wall',
  north: 'closed_wall',
  south: 'free_outflow',
};

export function injectUpstreamTributaryInflow(
  state: WaterFieldState,
  tributaryInflowM3s: number,
  dt: number
): number {
  if (tributaryInflowM3s <= 0 || dt <= 0) return 0;

  const { spec, h, hv, zb, solidMask } = state;
  const nx = spec.nx;

  const targetCells: number[] = [];
  for (let j = 1; j <= Math.min(6, spec.nz - 2); j++) {
    const z = cellCenterZ(spec, j);
    if (z > -295) break;
    for (let i = 1; i < nx - 1; i++) {
      const idx = j * nx + i;
      if (solidMask[idx]) continue;
      const x = cellCenterX(spec, i);
      if (Math.abs(x) <= 22 && zb[idx] <= 66) {
        targetCells.push(idx);
      }
    }
  }

  if (targetCells.length === 0) {
    for (let i = 1; i < nx - 1; i++) {
      const idx = 2 * nx + i;
      if (!solidMask[idx] && Math.abs(cellCenterX(spec, i)) <= 24) {
        targetCells.push(idx);
      }
    }
  }
  if (targetCells.length === 0) return 0;

  const volumeAdded = tributaryInflowM3s * dt;
  const dhPerCell = volumeAdded / (targetCells.length * spec.cellAreaM2);
  const inflowSpeedZ = Math.min(6.0, 1.2 + tributaryInflowM3s / 240.0);

  for (const idx of targetCells) {
    h[idx] += dhPerCell;
    hv[idx] += dhPerCell * inflowSpeedZ;
  }

  return volumeAdded;
}

export function applyPrecipitationAndEvaporation(
  state: WaterFieldState,
  rainfallMmH: number,
  evaporationMmDay: number,
  evaporationEnabled: boolean,
  dt: number,
  epsDry = 1e-4
): { rainVolumeM3: number; evapVolumeM3: number } {
  if (dt <= 0) return { rainVolumeM3: 0, evapVolumeM3: 0 };

  const rainRateMps = Math.max(0, rainfallMmH) / 3600000.0;
  const evapRateMps = evaporationEnabled ? Math.max(0, evaporationMmDay) / 86400000.0 : 0;

  const dhRain = rainRateMps * dt;
  const dhEvap = evapRateMps * dt;

  if (dhRain <= 0 && dhEvap <= 0) {
    return { rainVolumeM3: 0, evapVolumeM3: 0 };
  }

  const { cellCount, spec, h, hu, hv, solidMask } = state;
  let rainDepthSum = 0;
  let evapDepthSum = 0;

  for (let i = 0; i < cellCount; i++) {
    if (solidMask[i]) continue;

    if (dhRain > 0) {
      h[i] += dhRain;
      rainDepthSum += dhRain;
    }

    if (dhEvap > 0 && h[i] > epsDry) {
      const removed = Math.min(h[i] - epsDry, dhEvap);
      if (removed > 0) {
        const oldH = h[i];
        const nextH = oldH - removed;
        const ratio = nextH / oldH;
        h[i] = nextH;
        hu[i] *= ratio;
        hv[i] *= ratio;
        evapDepthSum += removed;
      }
    }
  }

  return {
    rainVolumeM3: rainDepthSum * spec.cellAreaM2,
    evapVolumeM3: evapDepthSum * spec.cellAreaM2,
  };
}
