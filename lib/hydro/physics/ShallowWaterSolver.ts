/**
 * Conservative Finite-Volume 2D Shallow Water Equations Solver
 *
 * Features:
 * - Audusse et al. (2004) Hydrostatic Reconstruction -> exact Lake-at-Rest C-property
 * - Selectable HLL or HLLC Riemann Fluxes with dry-bed rarefaction wave speeds
 * - 1st-order Godunov or 2nd-order MUSCL reconstruction with TVD minmod limiter
 * - SSP-RK2 (Heun) or Forward Euler integration
 * - Point-implicit Manning friction & wind shear + adaptive CFL
 */

import { DomainBoundaryConfig } from './BoundaryConditions';
import { NumericalScheme, SpatialOrder, TimeIntegrator } from './PhysicsConfig';
import { updateDerivedFields, WaterFieldState } from './WaterState';

export interface ShallowWaterStepParams {
  gravityMps2: number;
  scheme: NumericalScheme;
  spatialOrder: SpatialOrder;
  epsDry: number;
  frictionMinDepthM: number;
  manningMultiplier: number;
  coriolisF: number;
  windForceX: number;
  windForceZ: number;
  boundaries: DomainBoundaryConfig;
}

export class ShallowWaterWorkspace {
  readonly cellCount: number;
  fluxX0: Float64Array;
  fluxX1: Float64Array;
  fluxX2: Float64Array;
  fluxZ0: Float64Array;
  fluxZ1: Float64Array;
  fluxZ2: Float64Array;

  h0: Float64Array;
  hu0: Float64Array;
  hv0: Float64Array;
  h1: Float64Array;
  hu1: Float64Array;
  hv1: Float64Array;

  slopeEtaX: Float64Array;
  slopeEtaZ: Float64Array;
  slopeUX: Float64Array;
  slopeUZ: Float64Array;
  slopeVX: Float64Array;
  slopeVZ: Float64Array;

  constructor(nx: number, nz: number) {
    const faceCountX = (nx + 1) * nz;
    const faceCountZ = nx * (nz + 1);
    const n = nx * nz;
    this.cellCount = n;

    this.fluxX0 = new Float64Array(faceCountX);
    this.fluxX1 = new Float64Array(faceCountX);
    this.fluxX2 = new Float64Array(faceCountX);
    this.fluxZ0 = new Float64Array(faceCountZ);
    this.fluxZ1 = new Float64Array(faceCountZ);
    this.fluxZ2 = new Float64Array(faceCountZ);

    this.h0 = new Float64Array(n);
    this.hu0 = new Float64Array(n);
    this.hv0 = new Float64Array(n);
    this.h1 = new Float64Array(n);
    this.hu1 = new Float64Array(n);
    this.hv1 = new Float64Array(n);

    this.slopeEtaX = new Float64Array(n);
    this.slopeEtaZ = new Float64Array(n);
    this.slopeUX = new Float64Array(n);
    this.slopeUZ = new Float64Array(n);
    this.slopeVX = new Float64Array(n);
    this.slopeVZ = new Float64Array(n);
  }
}

function minmod(a: number, b: number): number {
  if (a * b <= 0) return 0;
  return Math.abs(a) < Math.abs(b) ? a : b;
}

function computeRiemannFlux(
  hL: number,
  unL: number,
  utL: number,
  hR: number,
  unR: number,
  utR: number,
  g: number,
  epsDry: number,
  scheme: NumericalScheme,
  out: [number, number, number]
): void {
  if (hL <= epsDry && hR <= epsDry) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return;
  }

  const cL = Math.sqrt(g * Math.max(0, hL));
  const cR = Math.sqrt(g * Math.max(0, hR));

  let sL: number;
  let sR: number;
  if (hL <= epsDry) {
    sL = unR - 2.0 * cR;
    sR = unR + cR;
  } else if (hR <= epsDry) {
    sL = unL - cL;
    sR = unL + 2.0 * cL;
  } else {
    const uStar = 0.5 * (unL + unR) + cL - cR;
    const cStar = 0.5 * (cL + cR) + 0.25 * (unL - unR);
    sL = Math.min(unL - cL, uStar - cStar);
    sR = Math.max(unR + cR, uStar + cStar);
  }

  const fL0 = hL * unL;
  const fL1 = hL * unL * unL + 0.5 * g * hL * hL;
  const fL2 = hL * unL * utL;

  const fR0 = hR * unR;
  const fR1 = hR * unR * unR + 0.5 * g * hR * hR;
  const fR2 = hR * unR * utR;

  if (sL >= 0) {
    out[0] = fL0;
    out[1] = fL1;
    out[2] = fL2;
    return;
  }
  if (sR <= 0) {
    out[0] = fR0;
    out[1] = fR1;
    out[2] = fR2;
    return;
  }

  const denom = sR - sL;
  if (denom <= 1e-12) {
    out[0] = 0.5 * (fL0 + fR0);
    out[1] = 0.5 * (fL1 + fR1);
    out[2] = 0.5 * (fL2 + fR2);
    return;
  }

  const f0Hll = (sR * fL0 - sL * fR0 + sL * sR * (hR - hL)) / denom;
  const f1Hll = (sR * fL1 - sL * fR1 + sL * sR * (hR * unR - hL * unL)) / denom;

  if (scheme === 'HLL' || hL <= epsDry || hR <= epsDry) {
    out[0] = f0Hll;
    out[1] = f1Hll;
    out[2] = (sR * fL2 - sL * fR2 + sL * sR * (hR * utR - hL * utL)) / denom;
    return;
  }

  const denStar = hR * (unR - sR) - hL * (unL - sL);
  let sStar = 0;
  if (Math.abs(denStar) > 1e-12) {
    sStar =
      (sL * hR * (unR - sR) - sR * hL * (unL - sL)) / denStar;
  } else {
    sStar = 0.5 * (unL + unR);
  }

  out[0] = f0Hll;
  out[1] = f1Hll;
  out[2] = f0Hll * (sStar >= 0 ? utL : utR);
}

export function computeAdaptiveDt(
  state: WaterFieldState,
  gravityMps2: number,
  cflNumber: number,
  minDt: number,
  maxDt: number,
  epsDry = 1e-4
): { dt: number; maxSpeedMps: number; maxFroude: number } {
  const { spec, cellCount, h, u, v, solidMask } = state;
  let maxWaveX = 0;
  let maxWaveZ = 0;
  let maxSpeed = 0;
  let maxFroude = 0;

  for (let i = 0; i < cellCount; i++) {
    if (solidMask[i]) continue;
    const hi = h[i];
    if (hi <= epsDry) continue;

    const ui = Math.abs(u[i]);
    const vi = Math.abs(v[i]);
    const c = Math.sqrt(gravityMps2 * hi);
    const spd = Math.sqrt(ui * ui + vi * vi);

    if (spd > maxSpeed) maxSpeed = spd;
    if (c > 1e-5) {
      const fr = spd / c;
      if (fr > maxFroude) maxFroude = fr;
    }

    const wx = ui + c;
    const wz = vi + c;
    if (wx > maxWaveX) maxWaveX = wx;
    if (wz > maxWaveZ) maxWaveZ = wz;
  }

  const rateX = maxWaveX / spec.dx;
  const rateZ = maxWaveZ / spec.dz;
  const maxRate = Math.max(rateX, rateZ, 1e-5);
  const rawDt = (cflNumber * 0.85) / maxRate;

  return {
    dt: Math.max(minDt, Math.min(maxDt, rawDt)),
    maxSpeedMps: maxSpeed,
    maxFroude,
  };
}

function executeEulerSweStep(
  state: WaterFieldState,
  dt: number,
  params: ShallowWaterStepParams,
  ws: ShallowWaterWorkspace
): number {
  const { spec, zb, manningN, solidMask, h, hu, hv, eta, u, v, foam } = state;
  const nx = spec.nx;
  const nz = spec.nz;
  const dx = spec.dx;
  const dz = spec.dz;
  const g = params.gravityMps2;
  const epsDry = params.epsDry;
  const scheme = params.scheme;
  const secondOrder = params.spatialOrder === 2;

  updateDerivedFields(state, epsDry, false, g);

  if (secondOrder) {
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        if (solidMask[idx] || h[idx] <= epsDry) {
          ws.slopeEtaX[idx] = 0;
          ws.slopeEtaZ[idx] = 0;
          ws.slopeUX[idx] = 0;
          ws.slopeUZ[idx] = 0;
          ws.slopeVX[idx] = 0;
          ws.slopeVZ[idx] = 0;
          continue;
        }

        const iL = Math.max(0, i - 1);
        const iR = Math.min(nx - 1, i + 1);
        const idxL = j * nx + iL;
        const idxR = j * nx + iR;
        const wetL = i > 0 && !solidMask[idxL] && h[idxL] > epsDry;
        const wetR = i < nx - 1 && !solidMask[idxR] && h[idxR] > epsDry;
        if (wetL && wetR) {
          ws.slopeEtaX[idx] = minmod(eta[idx] - eta[idxL], eta[idxR] - eta[idx]);
          ws.slopeUX[idx] = minmod(u[idx] - u[idxL], u[idxR] - u[idx]);
          ws.slopeVX[idx] = minmod(v[idx] - v[idxL], v[idxR] - v[idx]);
        } else {
          ws.slopeEtaX[idx] = 0;
          ws.slopeUX[idx] = 0;
          ws.slopeVX[idx] = 0;
        }

        const jD = Math.max(0, j - 1);
        const jU = Math.min(nz - 1, j + 1);
        const idxD = jD * nx + i;
        const idxU = jU * nx + i;
        const wetD = j > 0 && !solidMask[idxD] && h[idxD] > epsDry;
        const wetU = j < nz - 1 && !solidMask[idxU] && h[idxU] > epsDry;
        if (wetD && wetU) {
          ws.slopeEtaZ[idx] = minmod(eta[idx] - eta[idxD], eta[idxU] - eta[idx]);
          ws.slopeUZ[idx] = minmod(u[idx] - u[idxD], u[idxU] - u[idx]);
          ws.slopeVZ[idx] = minmod(v[idx] - v[idxD], v[idxU] - v[idx]);
        } else {
          ws.slopeEtaZ[idx] = 0;
          ws.slopeUZ[idx] = 0;
          ws.slopeVZ[idx] = 0;
        }
      }
    }
  }

  const fluxTmp: [number, number, number] = [0, 0, 0];
  let boundaryMassFluxRateM3s = 0;

  // X-interfaces
  const strideX = nx + 1;
  for (let j = 0; j < nz; j++) {
    for (let iface = 0; iface <= nx; iface++) {
      const fIdx = j * strideX + iface;
      const iL = iface - 1;
      const iR = iface;

      let zbL: number;
      let zbR: number;
      let hL_cell: number;
      let hR_cell: number;
      let etaL: number;
      let etaR: number;
      let uL: number;
      let uR: number;
      let vL: number;
      let vR: number;

      if (iL < 0) {
        const idxR = j * nx + iR;
        if (solidMask[idxR]) {
          ws.fluxX0[fIdx] = 0;
          ws.fluxX1[fIdx] = 0;
          ws.fluxX2[fIdx] = 0;
          continue;
        }
        zbR = zb[idxR];
        hR_cell = h[idxR];
        etaR = eta[idxR];
        uR = u[idxR];
        vR = v[idxR];
        if (params.boundaries.west === 'free_outflow') {
          zbL = zbR;
          hL_cell = hR_cell;
          etaL = etaR;
          uL = Math.min(0, uR);
          vL = vR;
        } else {
          zbL = zbR;
          hL_cell = hR_cell;
          etaL = etaR;
          uL = -uR;
          vL = vR;
        }
      } else if (iR >= nx) {
        const idxL = j * nx + iL;
        if (solidMask[idxL]) {
          ws.fluxX0[fIdx] = 0;
          ws.fluxX1[fIdx] = 0;
          ws.fluxX2[fIdx] = 0;
          continue;
        }
        zbL = zb[idxL];
        hL_cell = h[idxL];
        etaL = eta[idxL];
        uL = u[idxL];
        vL = v[idxL];
        if (params.boundaries.east === 'free_outflow') {
          zbR = zbL;
          hR_cell = hL_cell;
          etaR = etaL;
          uR = Math.max(0, uL);
          vR = vL;
        } else {
          zbR = zbL;
          hR_cell = hL_cell;
          etaR = etaL;
          uR = -uL;
          vR = vL;
        }
      } else {
        const idxL = j * nx + iL;
        const idxR = j * nx + iR;
        const sL = solidMask[idxL];
        const sR = solidMask[idxR];
        if (sL && sR) {
          ws.fluxX0[fIdx] = 0;
          ws.fluxX1[fIdx] = 0;
          ws.fluxX2[fIdx] = 0;
          continue;
        } else if (sL) {
          zbR = zb[idxR];
          hR_cell = h[idxR];
          etaR = eta[idxR];
          uR = u[idxR];
          vR = v[idxR];
          zbL = zbR;
          hL_cell = hR_cell;
          etaL = etaR;
          uL = -uR;
          vL = vR;
        } else if (sR) {
          zbL = zb[idxL];
          hL_cell = h[idxL];
          etaL = eta[idxL];
          uL = u[idxL];
          vL = v[idxL];
          zbR = zbL;
          hR_cell = hL_cell;
          etaR = etaL;
          uR = -uL;
          vR = vL;
        } else {
          zbL = zb[idxL];
          zbR = zb[idxR];
          hL_cell = h[idxL];
          hR_cell = h[idxR];
          if (secondOrder) {
            etaL = eta[idxL] + 0.5 * ws.slopeEtaX[idxL];
            etaR = eta[idxR] - 0.5 * ws.slopeEtaX[idxR];
            uL = u[idxL] + 0.5 * ws.slopeUX[idxL];
            uR = u[idxR] - 0.5 * ws.slopeUX[idxR];
            vL = v[idxL] + 0.5 * ws.slopeVX[idxL];
            vR = v[idxR] - 0.5 * ws.slopeVX[idxR];
            zbL = etaL - hL_cell;
            zbR = etaR - hR_cell;
          } else {
            etaL = eta[idxL];
            etaR = eta[idxR];
            uL = u[idxL];
            uR = u[idxR];
            vL = v[idxL];
            vR = v[idxR];
          }
        }
      }

      const zStar = Math.max(zbL, zbR);
      const hRecL = Math.max(0, etaL - zStar);
      const hRecR = Math.max(0, etaR - zStar);

      computeRiemannFlux(hRecL, uL, vL, hRecR, uR, vR, g, epsDry, scheme, fluxTmp);
      ws.fluxX0[fIdx] = fluxTmp[0];
      ws.fluxX1[fIdx] = fluxTmp[1];
      ws.fluxX2[fIdx] = fluxTmp[2];

      if (iface === 0) boundaryMassFluxRateM3s += fluxTmp[0] * dz;
      else if (iface === nx) boundaryMassFluxRateM3s -= fluxTmp[0] * dz;
    }
  }

  // Z-interfaces
  for (let jface = 0; jface <= nz; jface++) {
    for (let i = 0; i < nx; i++) {
      const fIdx = jface * nx + i;
      const jD = jface - 1;
      const jU = jface;

      let zbD: number;
      let zbU: number;
      let hD_cell: number;
      let hU_cell: number;
      let etaD: number;
      let etaU: number;
      let uD: number;
      let uU: number;
      let vD: number;
      let vU: number;

      if (jD < 0) {
        const idxU = jU * nx + i;
        if (solidMask[idxU]) {
          ws.fluxZ0[fIdx] = 0;
          ws.fluxZ1[fIdx] = 0;
          ws.fluxZ2[fIdx] = 0;
          continue;
        }
        zbU = zb[idxU];
        hU_cell = h[idxU];
        etaU = eta[idxU];
        uU = u[idxU];
        vU = v[idxU];
        if (params.boundaries.north === 'free_outflow') {
          zbD = zbU;
          hD_cell = hU_cell;
          etaD = etaU;
          uD = uU;
          vD = Math.min(0, vU);
        } else {
          zbD = zbU;
          hD_cell = hU_cell;
          etaD = etaU;
          uD = uU;
          vD = -vU;
        }
      } else if (jU >= nz) {
        const idxD = jD * nx + i;
        if (solidMask[idxD]) {
          ws.fluxZ0[fIdx] = 0;
          ws.fluxZ1[fIdx] = 0;
          ws.fluxZ2[fIdx] = 0;
          continue;
        }
        zbD = zb[idxD];
        hD_cell = h[idxD];
        etaD = eta[idxD];
        uD = u[idxD];
        vD = v[idxD];
        if (params.boundaries.south === 'free_outflow') {
          zbU = zbD;
          hU_cell = hD_cell;
          etaU = etaD;
          uU = uD;
          vU = Math.max(0, vD);
        } else {
          zbU = zbD;
          hU_cell = hD_cell;
          etaU = etaD;
          uU = uD;
          vU = -vD;
        }
      } else {
        const idxD = jD * nx + i;
        const idxU = jU * nx + i;
        const sD = solidMask[idxD];
        const sU = solidMask[idxU];
        if (sD && sU) {
          ws.fluxZ0[fIdx] = 0;
          ws.fluxZ1[fIdx] = 0;
          ws.fluxZ2[fIdx] = 0;
          continue;
        } else if (sD) {
          zbU = zb[idxU];
          hU_cell = h[idxU];
          etaU = eta[idxU];
          uU = u[idxU];
          vU = v[idxU];
          zbD = zbU;
          hD_cell = hU_cell;
          etaD = etaU;
          uD = uU;
          vD = -vU;
        } else if (sU) {
          zbD = zb[idxD];
          hD_cell = h[idxD];
          etaD = eta[idxD];
          uD = u[idxD];
          vD = v[idxD];
          zbU = zbD;
          hU_cell = hD_cell;
          etaU = etaD;
          uU = uD;
          vU = -vD;
        } else {
          zbD = zb[idxD];
          zbU = zb[idxU];
          hD_cell = h[idxD];
          hU_cell = h[idxU];
          if (secondOrder) {
            etaD = eta[idxD] + 0.5 * ws.slopeEtaZ[idxD];
            etaU = eta[idxU] - 0.5 * ws.slopeEtaZ[idxU];
            uD = u[idxD] + 0.5 * ws.slopeUZ[idxD];
            uU = u[idxU] - 0.5 * ws.slopeUZ[idxU];
            vD = v[idxD] + 0.5 * ws.slopeVZ[idxD];
            vU = v[idxU] - 0.5 * ws.slopeVZ[idxU];
            zbD = etaD - hD_cell;
            zbU = etaU - hU_cell;
          } else {
            etaD = eta[idxD];
            etaU = eta[idxU];
            uD = u[idxD];
            uU = u[idxU];
            vD = v[idxD];
            vU = v[idxU];
          }
        }
      }

      const zStar = Math.max(zbD, zbU);
      const hRecD = Math.max(0, etaD - zStar);
      const hRecU = Math.max(0, etaU - zStar);

      computeRiemannFlux(hRecD, vD, uD, hRecU, vU, uU, g, epsDry, scheme, fluxTmp);
      ws.fluxZ0[fIdx] = fluxTmp[0];
      ws.fluxZ1[fIdx] = fluxTmp[1];
      ws.fluxZ2[fIdx] = fluxTmp[2];

      if (jface === 0) boundaryMassFluxRateM3s += fluxTmp[0] * dx;
      else if (jface === nz) boundaryMassFluxRateM3s -= fluxTmp[0] * dx;
    }
  }

  // Cell Update + Audusse Pressure Correction + Point-Implicit Manning Friction + Wind
  const invDx = 1.0 / dx;
  const invDz = 1.0 / dz;
  const windFx = params.windForceX;
  const windFz = params.windForceZ;
  const coriolisF = params.coriolisF;
  const manningMult = params.manningMultiplier;
  const fMinH = params.frictionMinDepthM;

  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      if (solidMask[idx]) continue;

      const fXL = j * strideX + i;
      const fXR = j * strideX + (i + 1);
      const fZD = j * nx + i;
      const fZU = (j + 1) * nx + i;

      const zbC = zb[idx];
      const hC = h[idx];
      const etaC = secondOrder ? eta[idx] : zbC + hC;

      const etaCL = secondOrder ? etaC - 0.5 * ws.slopeEtaX[idx] : etaC;
      const etaCR = secondOrder ? etaC + 0.5 * ws.slopeEtaX[idx] : etaC;
      const etaCD = secondOrder ? etaC - 0.5 * ws.slopeEtaZ[idx] : etaC;
      const etaCU = secondOrder ? etaC + 0.5 * ws.slopeEtaZ[idx] : etaC;

      const zbCL = secondOrder ? etaCL - hC : zbC;
      const zbCR = secondOrder ? etaCR - hC : zbC;
      const zbCD = secondOrder ? etaCD - hC : zbC;
      const zbCU = secondOrder ? etaCU - hC : zbC;

      let zbL = zbCL;
      if (i > 0 && !solidMask[idx - 1]) {
        const idxL = idx - 1;
        zbL = secondOrder ? eta[idxL] + 0.5 * ws.slopeEtaX[idxL] - h[idxL] : zb[idxL];
      }
      let zbR = zbCR;
      if (i < nx - 1 && !solidMask[idx + 1]) {
        const idxR = idx + 1;
        zbR = secondOrder ? eta[idxR] - 0.5 * ws.slopeEtaX[idxR] - h[idxR] : zb[idxR];
      }
      let zbD = zbCD;
      if (j > 0 && !solidMask[idx - nx]) {
        const idxD = idx - nx;
        zbD = secondOrder ? eta[idxD] + 0.5 * ws.slopeEtaZ[idxD] - h[idxD] : zb[idxD];
      }
      let zbU = zbCU;
      if (j < nz - 1 && !solidMask[idx + nx]) {
        const idxU = idx + nx;
        zbU = secondOrder ? eta[idxU] - 0.5 * ws.slopeEtaZ[idxU] - h[idxU] : zb[idxU];
      }

      const hRecL = Math.max(0, etaCL - Math.max(zbL, zbCL));
      const hRecR = Math.max(0, etaCR - Math.max(zbCR, zbR));
      const hRecD = Math.max(0, etaCD - Math.max(zbD, zbCD));
      const hRecU = Math.max(0, etaCU - Math.max(zbCU, zbU));

      const pCorrX = 0.5 * g * (hRecR * hRecR - hRecL * hRecL);
      const pCorrZ = 0.5 * g * (hRecU * hRecU - hRecD * hRecD);
      const sSlopeX = secondOrder ? -g * hC * (zbCR - zbCL) * invDx : 0;
      const sSlopeZ = secondOrder ? -g * hC * (zbCU - zbCD) * invDz : 0;

      const dh =
        (ws.fluxX0[fXR] - ws.fluxX0[fXL]) * invDx +
        (ws.fluxZ0[fZU] - ws.fluxZ0[fZD]) * invDz;

      const nextH = hC - dt * dh;
      if (nextH <= 0) {
        h[idx] = 0;
        hu[idx] = 0;
        hv[idx] = 0;
        foam[idx] *= Math.exp(-0.5 * dt);
        continue;
      }

      const dhuFlux =
        (ws.fluxX1[fXR] - ws.fluxX1[fXL] - pCorrX) * invDx +
        (ws.fluxZ2[fZU] - ws.fluxZ2[fZD]) * invDz;
      const dhvFlux =
        (ws.fluxX2[fXR] - ws.fluxX2[fXL]) * invDx +
        (ws.fluxZ1[fZU] - ws.fluxZ1[fZD] - pCorrZ) * invDz;

      const windWeight = Math.min(1.0, nextH / 0.25);
      const coriolisX = coriolisF !== 0 ? coriolisF * hv[idx] : 0;
      const coriolisZ = coriolisF !== 0 ? -coriolisF * hu[idx] : 0;

      let nextHu = hu[idx] + dt * (-dhuFlux + sSlopeX + windFx * windWeight + coriolisX);
      let nextHv = hv[idx] + dt * (-dhvFlux + sSlopeZ + windFz * windWeight + coriolisZ);

      const qMag = Math.sqrt(nextHu * nextHu + nextHv * nextHv);
      if (qMag > 1e-12) {
        const nVal = manningN[idx] * manningMult;
        const hEff = Math.max(nextH, fMinH);
        const h73 = Math.pow(hEff, 7.0 / 3.0);
        const frictionDenom = 1.0 + (dt * g * nVal * nVal * qMag) / h73;
        nextHu /= frictionDenom;
        nextHv /= frictionDenom;
      }

      if (nextH <= epsDry) {
        nextHu = 0;
        nextHv = 0;
      }

      h[idx] = nextH;
      hu[idx] = nextHu;
      hv[idx] = nextHv;

      const spd = nextH > epsDry ? Math.sqrt(nextHu * nextHu + nextHv * nextHv) / nextH : 0;
      const fr = nextH > epsDry ? spd / Math.sqrt(g * nextH) : 0;
      const foamGen = Math.max(0, fr - 0.65) * 0.45 * dt;
      foam[idx] = Math.max(0, Math.min(1, foam[idx] * Math.exp(-0.35 * dt) + foamGen));
    }
  }

  return boundaryMassFluxRateM3s * dt;
}

export function advanceSolverSubstep(
  state: WaterFieldState,
  dt: number,
  integrator: TimeIntegrator,
  params: ShallowWaterStepParams,
  ws: ShallowWaterWorkspace
): number {
  if (integrator === 'euler') {
    const fluxVol = executeEulerSweStep(state, dt, params, ws);
    updateDerivedFields(state, params.epsDry, true, params.gravityMps2);
    return fluxVol;
  }

  ws.h0.set(state.h);
  ws.hu0.set(state.hu);
  ws.hv0.set(state.hv);

  const flux1 = executeEulerSweStep(state, dt, params, ws);
  const flux2 = executeEulerSweStep(state, dt, params, ws);

  const { cellCount, h, hu, hv, solidMask } = state;
  for (let i = 0; i < cellCount; i++) {
    if (solidMask[i]) continue;
    const hAvg = 0.5 * (ws.h0[i] + h[i]);
    if (hAvg <= params.epsDry) {
      h[i] = Math.max(0, hAvg);
      hu[i] = 0;
      hv[i] = 0;
    } else {
      h[i] = hAvg;
      hu[i] = 0.5 * (ws.hu0[i] + hu[i]);
      hv[i] = 0.5 * (ws.hv0[i] + hv[i]);
    }
  }

  updateDerivedFields(state, params.epsDry, true, params.gravityMps2);
  return 0.5 * (flux1 + flux2);
}
