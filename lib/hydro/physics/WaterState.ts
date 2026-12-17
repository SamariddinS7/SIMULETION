/**
 * Conservative Shallow Water Simulation State Buffers (Double Precision Float64)
 */

import { WaterGridSpec } from './WaterGrid';

export interface WaterFieldState {
  spec: WaterGridSpec;
  cellCount: number;
  zb: Float64Array;
  manningN: Float64Array;
  solidMask: Uint8Array;
  h: Float64Array;
  hu: Float64Array;
  hv: Float64Array;
  eta: Float64Array;
  u: Float64Array;
  v: Float64Array;
  froude: Float64Array;
  foam: Float64Array;
  maxDepth: Float64Array;
}

export function createWaterFieldState(spec: WaterGridSpec): WaterFieldState {
  const n = spec.nx * spec.nz;
  return {
    spec,
    cellCount: n,
    zb: new Float64Array(n),
    manningN: new Float64Array(n).fill(0.035),
    solidMask: new Uint8Array(n),
    h: new Float64Array(n),
    hu: new Float64Array(n),
    hv: new Float64Array(n),
    eta: new Float64Array(n),
    u: new Float64Array(n),
    v: new Float64Array(n),
    froude: new Float64Array(n),
    foam: new Float64Array(n),
    maxDepth: new Float64Array(n),
  };
}

export function updateDerivedFields(
  state: WaterFieldState,
  epsDry = 1e-4,
  trackMaxDepth = true,
  gravityMps2 = 9.81
): void {
  const { cellCount, zb, h, hu, hv, eta, u, v, froude, maxDepth, solidMask } = state;

  for (let i = 0; i < cellCount; i++) {
    if (solidMask[i]) {
      h[i] = 0;
      hu[i] = 0;
      hv[i] = 0;
      u[i] = 0;
      v[i] = 0;
      eta[i] = zb[i];
      froude[i] = 0;
      continue;
    }

    let hi = h[i];
    if (!Number.isFinite(hi) || hi < 0) {
      hi = 0;
      h[i] = 0;
    }

    if (hi <= epsDry) {
      if (hi === 0) {
        hu[i] = 0;
        hv[i] = 0;
      }
      u[i] = 0;
      v[i] = 0;
      froude[i] = 0;
    } else {
      const hReg = Math.sqrt(hi * hi + epsDry * epsDry);
      let ui = hu[i] / hReg;
      let vi = hv[i] / hReg;

      const maxVel = 35.0;
      const spdSq = ui * ui + vi * vi;
      if (spdSq > maxVel * maxVel) {
        const scale = maxVel / Math.sqrt(spdSq);
        ui *= scale;
        vi *= scale;
        hu[i] = hi * ui;
        hv[i] = hi * vi;
      }

      u[i] = ui;
      v[i] = vi;
      const c = Math.sqrt(gravityMps2 * hi);
      froude[i] = c > 1e-5 ? Math.sqrt(ui * ui + vi * vi) / c : 0;
    }

    eta[i] = zb[i] + hi;
    if (trackMaxDepth && hi > maxDepth[i]) {
      maxDepth[i] = hi;
    }
  }
}

export function computeTotalFluidVolumeM3(state: WaterFieldState): number {
  let sumH = 0;
  const { cellCount, h, solidMask } = state;
  for (let i = 0; i < cellCount; i++) {
    if (!solidMask[i] && h[i] > 0) {
      sumH += h[i];
    }
  }
  return sumH * state.spec.cellAreaM2;
}
