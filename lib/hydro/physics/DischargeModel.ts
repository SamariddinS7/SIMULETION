/**
 * Physically Coupled Gate Orifice & Weir Discharge Model (No Double-Counting)
 */

import { HydraulicGateState } from './GateController';
import { cellCenterX, cellCenterZ } from './WaterGrid';
import { WaterFieldState } from './WaterState';

export interface GateDischargeStepResult {
  sluiceQ_m3s: number;
  spillwayQ_m3s: number;
  overtopQ_m3s: number;
  totalQ_m3s: number;
  transferredVolumeM3: number;
}

export function computeSingleGateHydraulics(
  gate: HydraulicGateState,
  upstreamSurfaceElevationM: number,
  tailwaterSurfaceElevationM: number,
  gravityMps2: number
): { qM3s: number; exitVelocityMps: number; headM: number } {
  const openFrac = Math.max(0, Math.min(1, gate.currentOpeningPct / 100.0));
  if (openFrac <= 0.001) {
    return { qM3s: 0, exitVelocityMps: 0, headM: 0 };
  }

  const headUpstream = Math.max(0, upstreamSurfaceElevationM - gate.sillElevationM);
  if (headUpstream <= 0.02) {
    return { qM3s: 0, exitVelocityMps: 0, headM: 0 };
  }

  if (gate.kind === 'low_level_sluice') {
    const netHead = Math.max(
      0,
      upstreamSurfaceElevationM - Math.max(gate.sillElevationM, tailwaterSurfaceElevationM)
    );
    if (netHead <= 0.02) return { qM3s: 0, exitVelocityMps: 0, headM: 0 };

    const Cd = 0.68;
    const Cv = 0.94;
    const effArea = gate.widthM * (gate.heightM * openFrac);
    const theoreticalVel = Math.sqrt(2.0 * gravityMps2 * netHead);
    return {
      qM3s: Cd * effArea * theoreticalVel,
      exitVelocityMps: Cv * theoreticalVel,
      headM: netHead,
    };
  }

  const openingHeight = gate.heightM * openFrac;
  const submergenceRatio =
    tailwaterSurfaceElevationM > gate.sillElevationM
      ? Math.max(0, Math.min(0.95, (tailwaterSurfaceElevationM - gate.sillElevationM) / headUpstream))
      : 0;
  const submergenceFactor = Math.pow(Math.max(0, 1 - Math.pow(submergenceRatio, 1.5)), 0.385);

  if (headUpstream <= openingHeight * 1.25) {
    const Cw = 2.18;
    const q = Cw * gate.widthM * Math.pow(headUpstream, 1.5) * submergenceFactor;
    const vel = Math.sqrt(2.0 * gravityMps2 * headUpstream);
    return { qM3s: q, exitVelocityMps: vel, headM: headUpstream };
  } else {
    const Cd = 0.65;
    const effHead = Math.max(0.1, headUpstream - 0.5 * openingHeight);
    const gateArea = gate.widthM * openingHeight;
    const vel = Math.sqrt(2.0 * gravityMps2 * effHead);
    const q = Cd * gateArea * vel * submergenceFactor;
    return { qM3s: q, exitVelocityMps: vel, headM: effHead };
  }
}

export function coupleGatesWithSolverGrid(
  state: WaterFieldState,
  gates: HydraulicGateState[],
  damCrestElevationM: number,
  damCrestLengthM: number,
  dt: number,
  gravityMps2: number,
  _waterDensityKgM3: number
): GateDischargeStepResult {
  if (dt <= 0) {
    return { sluiceQ_m3s: 0, spillwayQ_m3s: 0, overtopQ_m3s: 0, totalQ_m3s: 0, transferredVolumeM3: 0 };
  }

  const { spec, zb, h, hu, hv, solidMask } = state;
  const nx = spec.nx;
  const nz = spec.nz;

  let sluiceQ = 0;
  let spillwayQ = 0;
  let overtopQ = 0;
  let totalTransferredVol = 0;

  let maxForebayEta = 0;
  for (let j = 0; j < nz; j++) {
    const z = cellCenterZ(spec, j);
    if (z >= -42 && z <= -12) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        if (solidMask[idx] || h[idx] <= 0.05) continue;
        if (Math.abs(cellCenterX(spec, i)) <= damCrestLengthM * 0.5) {
          const eta = zb[idx] + h[idx];
          if (eta > maxForebayEta) maxForebayEta = eta;
        }
      }
    }
  }

  const findGateBands = (gateX: number, halfWidth: number) => {
    const intakeIdx: number[] = [];
    const outfallIdx: number[] = [];
    const effHalfW = Math.max(halfWidth, spec.dx * 0.85);
    for (let j = 0; j < nz; j++) {
      const z = cellCenterZ(spec, j);
      const inIntakeZ = z >= -36 && z <= -11;
      const inOutfallZ = z >= 11 && z <= 32;
      if (!inIntakeZ && !inOutfallZ) continue;
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        if (solidMask[idx]) continue;
        const x = cellCenterX(spec, i);
        if (Math.abs(x - gateX) <= effHalfW) {
          if (inIntakeZ) intakeIdx.push(idx);
          else outfallIdx.push(idx);
        }
      }
    }
    return { intakeIdx, outfallIdx };
  };

  for (const gate of gates) {
    const { intakeIdx, outfallIdx } = findGateBands(gate.centerX, gate.widthM * 0.6);
    if (intakeIdx.length === 0 || outfallIdx.length === 0) {
      gate.dischargeM3s = 0;
      gate.exitVelocityMps = 0;
      gate.hydraulicHeadM = 0;
      continue;
    }

    let upEtaSum = 0;
    let upWet = 0;
    let availableVol = 0;
    for (const idx of intakeIdx) {
      const hi = h[idx];
      if (hi > 0.01) {
        upEtaSum += zb[idx] + hi;
        upWet++;
        const drainableDepth = Math.max(0, zb[idx] + hi - gate.sillElevationM);
        availableVol += Math.min(hi, drainableDepth) * spec.cellAreaM2;
      }
    }
    const upstreamEta = upWet > 0 ? upEtaSum / upWet : 0;

    let downEtaSum = 0;
    for (const idx of outfallIdx) {
      downEtaSum += zb[idx] + h[idx];
    }
    const tailwaterEta = downEtaSum / outfallIdx.length;

    const hyd = computeSingleGateHydraulics(gate, upstreamEta, tailwaterEta, gravityMps2);
    const requestedVol = hyd.qM3s * dt;
    const actualVol = Math.min(requestedVol, availableVol * 0.65);

    if (actualVol > 1e-6 && availableVol > 1e-6) {
      const extractFrac = Math.min(0.65, actualVol / availableVol);
      for (const idx of intakeIdx) {
        const hi = h[idx];
        const drainable = Math.max(0, Math.min(hi, zb[idx] + hi - gate.sillElevationM));
        const dh = drainable * extractFrac;
        if (dh > 0 && hi > 1e-6) {
          const remainRatio = Math.max(0, hi - dh) / hi;
          h[idx] = Math.max(0, hi - dh);
          hu[idx] *= remainRatio;
          hv[idx] *= remainRatio;
        }
      }

      const dhOut = actualVol / (outfallIdx.length * spec.cellAreaM2);
      const injectMomZ = dhOut * Math.min(18.0, hyd.exitVelocityMps * 0.85);
      for (const idx of outfallIdx) {
        h[idx] += dhOut;
        hv[idx] += injectMomZ;
      }

      totalTransferredVol += actualVol;
    }

    const actualQ = dt > 0 ? actualVol / dt : hyd.qM3s;
    gate.dischargeM3s = actualQ;
    gate.exitVelocityMps = hyd.exitVelocityMps;
    gate.hydraulicHeadM = hyd.headM;

    if (gate.kind === 'low_level_sluice') sluiceQ += actualQ;
    else spillwayQ += actualQ;
  }

  if (maxForebayEta > damCrestElevationM + 0.02) {
    const head = maxForebayEta - damCrestElevationM;
    overtopQ = 1.7 * damCrestLengthM * Math.pow(head, 1.5);
    const { intakeIdx, outfallIdx } = findGateBands(0, damCrestLengthM * 0.4);
    if (intakeIdx.length > 0 && outfallIdx.length > 0) {
      let avail = 0;
      for (const idx of intakeIdx) {
        avail += Math.max(0, zb[idx] + h[idx] - damCrestElevationM) * spec.cellAreaM2;
      }
      const actualOverVol = Math.min(overtopQ * dt, avail * 0.5);
      if (actualOverVol > 1e-6 && avail > 1e-6) {
        const frac = Math.min(0.5, actualOverVol / avail);
        for (const idx of intakeIdx) {
          const dh = Math.max(0, zb[idx] + h[idx] - damCrestElevationM) * frac;
          if (dh > 0 && h[idx] > 1e-6) {
            const ratio = Math.max(0, h[idx] - dh) / h[idx];
            h[idx] -= dh;
            hu[idx] *= ratio;
            hv[idx] *= ratio;
          }
        }
        const dhOut = actualOverVol / (outfallIdx.length * spec.cellAreaM2);
        const velOut = Math.sqrt(2 * gravityMps2 * head);
        for (const idx of outfallIdx) {
          h[idx] += dhOut;
          hv[idx] += dhOut * velOut;
        }
        overtopQ = actualOverVol / dt;
        totalTransferredVol += actualOverVol;
      } else {
        overtopQ = 0;
      }
    }
  }

  return {
    sluiceQ_m3s: sluiceQ,
    spillwayQ_m3s: spillwayQ,
    overtopQ_m3s: overtopQ,
    totalQ_m3s: sluiceQ + spillwayQ + overtopQ,
    transferredVolumeM3: totalTransferredVol,
  };
}
