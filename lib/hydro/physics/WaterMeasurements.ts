/**
 * Virtual Gauges, Cross-Section Discharge Transects, & Scientific Export Utilities
 */

import { bilinearSampleField } from './WaterGrid';
import { WaterFieldState } from './WaterState';

export interface VirtualGauge {
  id: string;
  label: string;
  x: number;
  z: number;
}

export interface VirtualGaugeReading {
  id: string;
  label: string;
  x: number;
  z: number;
  bedElevationM: number;
  waterDepthM: number;
  surfaceElevationM: number;
  vxMps: number;
  vzMps: number;
  speedMps: number;
  froudeNumber: number;
  foam: number;
}

export interface CrossSectionTransect {
  id: string;
  label: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface CrossSectionReading {
  id: string;
  label: string;
  lengthM: number;
  wettedWidthM: number;
  wettedAreaM2: number;
  meanDepthM: number;
  maxDepthM: number;
  meanVelocityMps: number;
  dischargeM3s: number;
  meanFroude: number;
}

export function createDefaultCanyonGauges(): VirtualGauge[] {
  return [
    { id: 'gauge_upstream', label: 'Upstream Headwaters', x: 0, z: -180 },
    { id: 'gauge_dam_face', label: 'Dam Forebay', x: 0, z: -32 },
    { id: 'gauge_tailrace', label: 'Tailrace Plunge Pool', x: 0, z: 58 },
    { id: 'gauge_gorge_mid', label: 'Downstream Gorge', x: 0, z: 185 },
  ];
}

export function createDefaultCrossSections(): CrossSectionTransect[] {
  return [
    { id: 'xs_upstream', label: 'Reservoir Mid-Section (z=-150)', x1: -110, z1: -150, x2: 110, z2: -150 },
    { id: 'xs_tailrace', label: 'Dam Tailrace Transect (z=65)', x1: -55, z1: 65, x2: 55, z2: 65 },
    { id: 'xs_gorge', label: 'Downstream Gorge Transect (z=220)', x1: -55, z1: 220, x2: 55, z2: 220 },
  ];
}

export function sampleVirtualGauge(
  state: WaterFieldState,
  gauge: VirtualGauge,
  gravityMps2 = 9.81
): VirtualGaugeReading {
  const { spec, zb, h, u, v, foam } = state;
  const bedElevationM = bilinearSampleField(spec, zb, gauge.x, gauge.z);
  const waterDepthM = Math.max(0, bilinearSampleField(spec, h, gauge.x, gauge.z));
  const vxMps = waterDepthM > 1e-4 ? bilinearSampleField(spec, u, gauge.x, gauge.z) : 0;
  const vzMps = waterDepthM > 1e-4 ? bilinearSampleField(spec, v, gauge.x, gauge.z) : 0;
  const speedMps = Math.hypot(vxMps, vzMps);
  const c = Math.sqrt(gravityMps2 * Math.max(1e-4, waterDepthM));
  const froudeNumber = waterDepthM > 1e-3 ? speedMps / c : 0;
  const foamVal = bilinearSampleField(spec, foam, gauge.x, gauge.z);

  return {
    id: gauge.id,
    label: gauge.label,
    x: gauge.x,
    z: gauge.z,
    bedElevationM,
    waterDepthM,
    surfaceElevationM: bedElevationM + waterDepthM,
    vxMps,
    vzMps,
    speedMps,
    froudeNumber,
    foam: foamVal,
  };
}

export function measureCrossSectionDischarge(
  state: WaterFieldState,
  transect: CrossSectionTransect,
  gravityMps2 = 9.81,
  samples = 48
): CrossSectionReading {
  const dx = transect.x2 - transect.x1;
  const dz = transect.z2 - transect.z1;
  const lengthM = Math.max(1e-3, Math.hypot(dx, dz));
  const nx = -dz / lengthM;
  const nz = dx / lengthM;
  const ds = lengthM / samples;

  let wettedWidthM = 0;
  let wettedAreaM2 = 0;
  let maxDepthM = 0;
  let dischargeM3s = 0;
  let froudeWeighted = 0;

  for (let k = 0; k < samples; k++) {
    const t = (k + 0.5) / samples;
    const x = transect.x1 + dx * t;
    const z = transect.z1 + dz * t;
    const depth = Math.max(0, bilinearSampleField(state.spec, state.h, x, z));
    if (depth <= 1e-4) continue;

    const vx = bilinearSampleField(state.spec, state.u, x, z);
    const vz = bilinearSampleField(state.spec, state.v, x, z);
    const vn = vx * nx + vz * nz;
    const spd = Math.hypot(vx, vz);
    const fr = spd / Math.sqrt(gravityMps2 * depth);

    wettedWidthM += ds;
    wettedAreaM2 += depth * ds;
    if (depth > maxDepthM) maxDepthM = depth;
    dischargeM3s += depth * vn * ds;
    froudeWeighted += fr * depth * ds;
  }

  const meanDepthM = wettedWidthM > 0 ? wettedAreaM2 / wettedWidthM : 0;
  const meanVelocityMps = wettedAreaM2 > 0 ? Math.abs(dischargeM3s) / wettedAreaM2 : 0;
  const meanFroude = wettedAreaM2 > 0 ? froudeWeighted / wettedAreaM2 : 0;

  return {
    id: transect.id,
    label: transect.label,
    lengthM,
    wettedWidthM,
    wettedAreaM2,
    meanDepthM,
    maxDepthM,
    meanVelocityMps,
    dischargeM3s,
    meanFroude,
  };
}

export interface TelemetryTimeSeriesPoint {
  timeS: number;
  poolElevationM: number;
  tailwaterElevationM: number;
  reservoirVolumeM3: number;
  qInflowM3s: number;
  qOutflowTotalM3s: number;
  qSluiceM3s: number;
  qSpillwayM3s: number;
  maxVelocityMps: number;
  maxFroude: number;
  massErrorPct: number;
  gateAvgOpenPct: number;
}

export function exportTelemetryHistoryCsv(history: TelemetryTimeSeriesPoint[]): string {
  const header = [
    'time_s',
    'pool_elevation_m',
    'tailwater_elevation_m',
    'reservoir_volume_m3',
    'inflow_m3s',
    'outflow_total_m3s',
    'sluice_m3s',
    'spillway_m3s',
    'max_velocity_mps',
    'max_froude',
    'mass_error_pct',
    'gate_avg_open_pct',
  ].join(',');

  const rows = history.map((p) =>
    [
      p.timeS.toFixed(2),
      p.poolElevationM.toFixed(4),
      p.tailwaterElevationM.toFixed(4),
      p.reservoirVolumeM3.toFixed(2),
      p.qInflowM3s.toFixed(3),
      p.qOutflowTotalM3s.toFixed(3),
      p.qSluiceM3s.toFixed(3),
      p.qSpillwayM3s.toFixed(3),
      p.maxVelocityMps.toFixed(3),
      p.maxFroude.toFixed(3),
      p.massErrorPct.toFixed(6),
      p.gateAvgOpenPct.toFixed(2),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}

export function exportFieldEsriAsciiGrid(
  state: WaterFieldState,
  kind: 'depth' | 'speed' | 'max_depth' | 'surface_elevation'
): string {
  const { spec, h, u, v, maxDepth, eta } = state;
  const lines: string[] = [
    `ncols ${spec.nx}`,
    `nrows ${spec.nz}`,
    `xllcorner ${spec.minX.toFixed(3)}`,
    `yllcorner ${spec.minZ.toFixed(3)}`,
    `cellsize ${((spec.dx + spec.dz) * 0.5).toFixed(4)}`,
    `NODATA_value -9999`,
  ];

  for (let j = spec.nz - 1; j >= 0; j--) {
    const rowVals: string[] = [];
    for (let i = 0; i < spec.nx; i++) {
      const idx = j * spec.nx + i;
      let val = 0;
      if (kind === 'depth') val = h[idx];
      else if (kind === 'max_depth') val = maxDepth[idx];
      else if (kind === 'surface_elevation') val = h[idx] > 1e-4 ? eta[idx] : -9999;
      else val = h[idx] > 1e-4 ? Math.hypot(u[idx], v[idx]) : 0;
      rowVals.push(val.toFixed(4));
    }
    lines.push(rowVals.join(' '));
  }
  return lines.join('\n');
}
