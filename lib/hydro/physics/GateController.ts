/**
 * Hydraulic Multi-Gate Controller
 */

export type GateKind = 'low_level_sluice' | 'spillway_radial';
export type GateOperationalState = 'CLOSED' | 'OPENING' | 'CLOSING' | 'OPEN';

export interface HydraulicGateState {
  id: string;
  label: string;
  kind: GateKind;
  centerX: number;
  widthM: number;
  heightM: number;
  sillElevationM: number;
  currentOpeningPct: number;
  targetOpeningPct: number;
  speedPctPerSec: number;
  operationalState: GateOperationalState;
  dischargeM3s: number;
  exitVelocityMps: number;
  hydraulicHeadM: number;
}

export function createDefaultCanyonGates(): HydraulicGateState[] {
  return [
    {
      id: 'sluice_center',
      label: 'Low-Level Sluice Chute',
      kind: 'low_level_sluice',
      centerX: 0.0,
      widthM: 8.2,
      heightM: 9.0,
      sillElevationM: 18.0,
      currentOpeningPct: 75.0,
      targetOpeningPct: 75.0,
      speedPctPerSec: 12.0,
      operationalState: 'OPEN',
      dischargeM3s: 0,
      exitVelocityMps: 0,
      hydraulicHeadM: 0,
    },
    {
      id: 'spillway_bay_0',
      label: 'Spillway Radial Bay 1 (Left)',
      kind: 'spillway_radial',
      centerX: -17.2,
      widthM: 14.0,
      heightM: 12.0,
      sillElevationM: 64.0,
      currentOpeningPct: 0.0,
      targetOpeningPct: 0.0,
      speedPctPerSec: 10.0,
      operationalState: 'CLOSED',
      dischargeM3s: 0,
      exitVelocityMps: 0,
      hydraulicHeadM: 0,
    },
    {
      id: 'spillway_bay_1',
      label: 'Spillway Radial Bay 2 (Center)',
      kind: 'spillway_radial',
      centerX: 0.0,
      widthM: 14.0,
      heightM: 12.0,
      sillElevationM: 64.0,
      currentOpeningPct: 0.0,
      targetOpeningPct: 0.0,
      speedPctPerSec: 10.0,
      operationalState: 'CLOSED',
      dischargeM3s: 0,
      exitVelocityMps: 0,
      hydraulicHeadM: 0,
    },
    {
      id: 'spillway_bay_2',
      label: 'Spillway Radial Bay 3 (Right)',
      kind: 'spillway_radial',
      centerX: 17.2,
      widthM: 14.0,
      heightM: 12.0,
      sillElevationM: 64.0,
      currentOpeningPct: 0.0,
      targetOpeningPct: 0.0,
      speedPctPerSec: 10.0,
      operationalState: 'CLOSED',
      dischargeM3s: 0,
      exitVelocityMps: 0,
      hydraulicHeadM: 0,
    },
  ];
}

export function stepGateActuators(gates: HydraulicGateState[], dtSeconds: number): void {
  const safeDt = Math.max(0, dtSeconds);
  for (const gate of gates) {
    const diff = gate.targetOpeningPct - gate.currentOpeningPct;
    const maxDelta = gate.speedPctPerSec * safeDt;
    if (Math.abs(diff) <= maxDelta || Math.abs(diff) < 1e-4) {
      gate.currentOpeningPct = gate.targetOpeningPct;
      gate.operationalState = gate.currentOpeningPct <= 0.1 ? 'CLOSED' : 'OPEN';
    } else {
      gate.currentOpeningPct += Math.sign(diff) * maxDelta;
      gate.operationalState = diff > 0 ? 'OPENING' : 'CLOSING';
    }
    gate.currentOpeningPct = Math.max(0, Math.min(100, gate.currentOpeningPct));
  }
}

export function setGateTarget(
  gates: HydraulicGateState[],
  gateId: string,
  targetPct: number,
  immediate = false
): void {
  const clamped = Math.max(0, Math.min(100, targetPct));
  for (const gate of gates) {
    if (gate.id === gateId) {
      gate.targetOpeningPct = clamped;
      if (immediate) {
        gate.currentOpeningPct = clamped;
        gate.operationalState = clamped <= 0.1 ? 'CLOSED' : 'OPEN';
      }
    }
  }
}

export function setAllGatesTarget(
  gates: HydraulicGateState[],
  targetPct: number,
  kindFilter?: GateKind,
  immediate = false
): void {
  const clamped = Math.max(0, Math.min(100, targetPct));
  for (const gate of gates) {
    if (!kindFilter || gate.kind === kindFilter) {
      gate.targetOpeningPct = clamped;
      if (immediate) {
        gate.currentOpeningPct = clamped;
        gate.operationalState = clamped <= 0.1 ? 'CLOSED' : 'OPEN';
      }
    }
  }
}
