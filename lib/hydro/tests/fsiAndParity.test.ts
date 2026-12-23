import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  ComputeCapabilities,
  selectComputeEngine,
} from '../gpu/GPUCapabilityDetector';
import { computeArchimedesBuoyancyN } from '../interactions/BuoyancySystem';
import { computeQuadraticHydrodynamicDrag } from '../interactions/HydrodynamicDrag';
import {
  createCanyonBoatState,
  stepBoatWaterInteraction,
} from '../interactions/BoatWaterInteraction';
import {
  createCanyonHumanState,
  evaluateSegmentedHumanHydrostatics,
  stepHumanWaterInteraction,
} from '../interactions/HumanWaterInteraction';
import { DEFAULT_CANYON_BOUNDARIES } from '../physics/BoundaryConditions';
import { computeWaterDensityKgM3 } from '../physics/PhysicsConfig';
import { advanceSolverSubstep, ShallowWaterWorkspace } from '../physics/ShallowWaterSolver';
import { createGridSpec } from '../physics/WaterGrid';
import {
  exportFieldEsriAsciiGrid,
  exportTelemetryHistoryCsv,
  measureCrossSectionDischarge,
} from '../physics/WaterMeasurements';
import { HydroWaterSimulation } from '../physics/WaterSimulation';
import { createWaterFieldState, updateDerivedFields } from '../physics/WaterState';

function expectCloseTo(actual: number, expected: number, decimals = 2): void {
  const tol = 0.5 * Math.pow(10, -decimals);
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `Expected ${actual} to be close to ${expected} (tol=${tol})`
  );
}

/**
 * Exact Float32 port of the WebGL2 SWE_STEP_FRAG / WebGPU TSL compute kernel
 * (1st-order Audusse hydrostatic reconstruction + HLL Riemann flux + point-implicit Manning friction)
 * used to verify numerical kernel parity against the Float64 CPU SWE solver.
 */
function stepFloat32GpuKernelReference(
  hIn: Float32Array,
  huIn: Float32Array,
  hvIn: Float32Array,
  zb: Float32Array,
  manningN: Float32Array,
  solidMask: Uint8Array,
  nx: number,
  nz: number,
  dx: number,
  dz: number,
  dt: number,
  g: number,
  epsDry: number
): { h: Float32Array; hu: Float32Array; hv: Float32Array } {
  const f32 = Math.fround;
  const hOut = new Float32Array(nx * nz);
  const huOut = new Float32Array(nx * nz);
  const hvOut = new Float32Array(nx * nz);

  const hllFlux = (
    hL: number,
    unL: number,
    utL: number,
    hR: number,
    unR: number,
    utR: number
  ): [number, number, number] => {
    if (hL <= epsDry && hR <= epsDry) return [0, 0, 0];
    const cL = f32(Math.sqrt(f32(g * Math.max(0, hL))));
    const cR = f32(Math.sqrt(f32(g * Math.max(0, hR))));

    let sL: number;
    let sR: number;
    if (hL <= epsDry) {
      sL = f32(unR - 2 * cR);
      sR = f32(unR + cR);
    } else if (hR <= epsDry) {
      sL = f32(unL - cL);
      sR = f32(unL + 2 * cL);
    } else {
      const uStar = f32(0.5 * (unL + unR) + cL - cR);
      const cStar = f32(0.5 * (cL + cR) + 0.25 * (unL - unR));
      sL = Math.min(f32(unL - cL), f32(uStar - cStar));
      sR = Math.max(f32(unR + cR), f32(uStar + cStar));
    }

    const fL0 = f32(hL * unL);
    const fL1 = f32(hL * unL * unL + 0.5 * g * hL * hL);
    const fL2 = f32(hL * unL * utL);

    const fR0 = f32(hR * unR);
    const fR1 = f32(hR * unR * unR + 0.5 * g * hR * hR);
    const fR2 = f32(hR * unR * utR);

    if (sL >= 0) return [fL0, fL1, fL2];
    if (sR <= 0) return [fR0, fR1, fR2];

    const denom = Math.max(1e-6, f32(sR - sL));
    return [
      f32((sR * fL0 - sL * fR0 + sL * sR * (hR - hL)) / denom),
      f32((sR * fL1 - sL * fR1 + sL * sR * (hR * unR - hL * unL)) / denom),
      f32((sR * fL2 - sL * fR2 + sL * sR * (hR * utR - hL * utL)) / denom),
    ];
  };

  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      if (solidMask[idx] > 0) continue;

      const hC = Math.max(0, hIn[idx]);
      const huC = huIn[idx];
      const hvC = hvIn[idx];
      const zbC = zb[idx];
      const nM = manningN[idx];
      const hRegC = Math.max(hC, 1e-4);
      const uC = hC > epsDry ? f32(huC / hRegC) : 0;
      const vC = hC > epsDry ? f32(hvC / hRegC) : 0;
      const etaC = f32(zbC + hC);

      const sampleWall = (ni: number, nj: number, isXDir: boolean) => {
        const out = ni < 0 || ni >= nx || nj < 0 || nj >= nz;
        if (out || solidMask[nj * nx + ni] > 0) {
          return {
            h: hC,
            zb: zbC,
            u: isXDir ? -uC : uC,
            v: isXDir ? vC : -vC,
          };
        }
        const nIdx = nj * nx + ni;
        const hn = Math.max(0, hIn[nIdx]);
        const hReg = Math.max(hn, 1e-4);
        return {
          h: hn,
          zb: zb[nIdx],
          u: hn > epsDry ? f32(huIn[nIdx] / hReg) : 0,
          v: hn > epsDry ? f32(hvIn[nIdx] / hReg) : 0,
        };
      };

      const nbL = sampleWall(i - 1, j, true);
      const nbR = sampleWall(i + 1, j, true);
      const nbD = sampleWall(i, j - 1, false);
      const nbU = sampleWall(i, j + 1, false);

      const zStarR = Math.max(zbC, nbR.zb);
      const hCR = Math.max(0, etaC - zStarR);
      const fR = hllFlux(hCR, uC, vC, Math.max(0, nbR.zb + nbR.h - zStarR), nbR.u, nbR.v);
      const pCorrR = f32(0.5 * g * (hC * hC - hCR * hCR));

      const zStarL = Math.max(nbL.zb, zbC);
      const hCL = Math.max(0, etaC - zStarL);
      const fL = hllFlux(Math.max(0, nbL.zb + nbL.h - zStarL), nbL.u, nbL.v, hCL, uC, vC);
      const pCorrL = f32(0.5 * g * (hC * hC - hCL * hCL));

      const zStarU = Math.max(zbC, nbU.zb);
      const hCU = Math.max(0, etaC - zStarU);
      const fU = hllFlux(hCU, vC, uC, Math.max(0, nbU.zb + nbU.h - zStarU), nbU.v, nbU.u);
      const pCorrU = f32(0.5 * g * (hC * hC - hCU * hCU));

      const zStarD = Math.max(nbD.zb, zbC);
      const hCD = Math.max(0, etaC - zStarD);
      const fD = hllFlux(Math.max(0, nbD.zb + nbD.h - zStarD), nbD.v, nbD.u, hCD, vC, uC);
      const pCorrD = f32(0.5 * g * (hC * hC - hCD * hCD));

      const dh = (fR[0] - fL[0]) / dx + (fU[0] - fD[0]) / dz;
      const dhu = (fR[1] + pCorrR - (fL[1] + pCorrL)) / dx + (fU[2] - fD[2]) / dz;
      const dhv = (fR[2] - fL[2]) / dx + (fU[1] + pCorrU - (fD[1] + pCorrD)) / dz;

      const nextH = f32(Math.max(0, hC - dt * dh));
      if (nextH <= epsDry) {
        hOut[idx] = nextH;
        huOut[idx] = 0;
        hvOut[idx] = 0;
        continue;
      }

      let qx = f32(huC - dt * dhu);
      let qz = f32(hvC - dt * dhv);
      const qMag = Math.hypot(qx, qz);
      if (qMag > 1e-8) {
        const hEff = Math.max(nextH, 5e-3);
        const denom = 1 + (dt * g * nM * nM * qMag) / Math.pow(hEff, 7 / 3);
        qx = f32(qx / denom);
        qz = f32(qz / denom);
      }
      hOut[idx] = nextH;
      huOut[idx] = qx;
      hvOut[idx] = qz;
    }
  }

  return { h: hOut, hu: huOut, hv: hvOut };
}

describe('Fluid-Structure Interaction (FSI), Discharge Transects, & Compute Parity', () => {
  test('Archimedes buoyancy & segmented human immersion respond monotonically to draft & lung reserve', () => {
    const rho20 = computeWaterDensityKgM3(20);
    const fullB = computeArchimedesBuoyancyN(0.5, 0.5, rho20, 9.81);
    expectCloseTo(fullB.buoyancyForceN, 0.5 * 0.5 * rho20 * 9.81, 1);

    const shallow = evaluateSegmentedHumanHydrostatics(20.0, 20.0, 0.01, 0.9);
    assert.equal(shallow.buoyancyForceN, 0);
    assert.equal(shallow.submergedFraction, 0);

    const floating = evaluateSegmentedHumanHydrostatics(19.75, 20.0, 4.0, 0.95);
    const exhausted = evaluateSegmentedHumanHydrostatics(19.75, 20.0, 4.0, 0.1);
    assert.ok(floating.buoyancyForceN > exhausted.buoyancyForceN);
    assert.ok(floating.submergedFraction > 0.4);
    assert.ok(floating.submergedFraction < 1.0);

    const drag1 = computeQuadraticHydrodynamicDrag(1.0, 0, 0, 0, 1.0, 0.5, 1000);
    const drag2 = computeQuadraticHydrodynamicDrag(2.0, 0, 0, 0, 1.0, 0.5, 1000);
    assert.ok(drag1.fx < 0);
    expectCloseTo(drag2.magnitudeN / drag1.magnitudeN, 4.0, 4);
  });

  test('USV Boat & Human FSI settle smoothly on SWE water surface and advect with current', () => {
    const sim = new HydroWaterSimulation({
      config: { qualityTier: 'LOW' },
      initialPoolElevationM: 66.0,
      tributaryInflowM3s: 160,
    });
    sim.setGateOpeningTarget('sluice_center', 80, true);
    for (let i = 0; i < 30; i++) sim.step(0.05);

    let boat = createCanyonBoatState();
    let human = createCanyonHumanState();

    for (let i = 0; i < 40; i++) {
      boat = stepBoatWaterInteraction(boat, sim.state, 0.04, i * 0.04, null, 3, 0, 12, true);
      human = stepHumanWaterInteraction(human, sim.state, 0.04, i * 0.04, 3, 0, 12);
    }

    assert.equal(Number.isFinite(boat.y), true);
    assert.equal(Number.isFinite(boat.pitchRad), true);
    assert.ok(boat.submergedFraction >= 0);
    assert.ok(boat.submergedFraction <= 1);

    assert.equal(Number.isFinite(human.y), true);
    assert.ok(human.buoyancyForceN >= 0);
    assert.equal(Number.isFinite(human.dragForceN), true);
  });

  test('Cross-section volumetric discharge integral Q = integral h * (v . n) ds matches exact uniform channel analytical Q', () => {
    const spec = createGridSpec(50, 50, -50, 50, -50, 50);
    const state = createWaterFieldState(spec);

    for (let j = 0; j < spec.nz; j++) {
      for (let i = 0; i < spec.nx; i++) {
        const idx = j * spec.nx + i;
        const x = spec.minX + (i + 0.5) * spec.dx;
        state.zb[idx] = 0;
        if (Math.abs(x) <= 30) {
          state.h[idx] = 3.0;
          state.hu[idx] = 0.0;
          state.hv[idx] = 3.0 * 2.5;
        }
      }
    }
    updateDerivedFields(state, 1e-4, true);

    const reading = measureCrossSectionDischarge(
      state,
      { id: 'xs_test', label: 'Uniform Channel', x1: -50, z1: 0, x2: 50, z2: 0 },
      9.81,
      200
    );

    assert.ok(reading.wettedWidthM > 58);
    assert.ok(reading.wettedWidthM < 64);
    expectCloseTo(reading.wettedAreaM2, 180, -1);
    expectCloseTo(reading.dischargeM3s, 450, -2);
    expectCloseTo(reading.meanVelocityMps, 2.5, 1);
  });

  // Note: This test compares CPU Float64 reference solver against Float32 GPU kernel shader CPU reference implementation (stepFloat32GpuKernelReference) for numerical precision and algorithm parity (since headless environments do not execute WebGPU compute shaders directly).
  test('CPU Float64 HLL vs Float32 GPU kernel reference numerical precision parity', () => {
    const nx = 48;
    const nz = 12;
    const spec = createGridSpec(nx, nz, -120, 120, -30, 30);
    const cpuState = createWaterFieldState(spec);
    const ws = new ShallowWaterWorkspace(nx, nz);

    const zb32 = new Float32Array(cpuState.cellCount);
    const man32 = new Float32Array(cpuState.cellCount);
    let h32: Float32Array<ArrayBufferLike> = new Float32Array(cpuState.cellCount);
    let hu32: Float32Array<ArrayBufferLike> = new Float32Array(cpuState.cellCount);
    let hv32: Float32Array<ArrayBufferLike> = new Float32Array(cpuState.cellCount);

    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const x = spec.minX + (i + 0.5) * spec.dx;
        const bed = 1.5 * Math.sin(x * 0.04);
        const h0 = x < 0 ? 5.0 - bed : 1.5 - bed;
        cpuState.zb[idx] = bed;
        cpuState.manningN[idx] = 0.025;
        cpuState.h[idx] = Math.max(0, h0);
        zb32[idx] = bed;
        man32[idx] = 0.025;
        h32[idx] = cpuState.h[idx];
      }
    }
    updateDerivedFields(cpuState, 1e-4, true);

    const closedWalls = {
      ...DEFAULT_CANYON_BOUNDARIES,
      west: 'closed_wall' as const,
      east: 'closed_wall' as const,
      north: 'closed_wall' as const,
      south: 'closed_wall' as const,
    };

    const dt = 0.05;
    for (let s = 0; s < 20; s++) {
      advanceSolverSubstep(
        cpuState,
        dt,
        'euler',
        {
          gravityMps2: 9.81,
          scheme: 'HLL',
          spatialOrder: 1,
          epsDry: 1e-4,
          frictionMinDepthM: 5e-3,
          manningMultiplier: 1.0,
          coriolisF: 0,
          windForceX: 0,
          windForceZ: 0,
          boundaries: closedWalls,
        },
        ws
      );

      const next32 = stepFloat32GpuKernelReference(
        h32,
        hu32,
        hv32,
        zb32,
        man32,
        cpuState.solidMask,
        nx,
        nz,
        spec.dx,
        spec.dz,
        dt,
        9.81,
        1e-4
      );
      h32 = next32.h;
      hu32 = next32.hu;
      hv32 = next32.hv;
    }

    let maxAbsDh = 0;
    let maxAbsDhu = 0;
    for (let i = 0; i < cpuState.cellCount; i++) {
      maxAbsDh = Math.max(maxAbsDh, Math.abs(cpuState.h[i] - h32[i]));
      maxAbsDhu = Math.max(maxAbsDhu, Math.abs(cpuState.hu[i] - hu32[i]));
    }
    assert.ok(maxAbsDh < 1e-5, `CPU vs Float32 GPU depth divergence ${maxAbsDh} >= 1e-5 m`);
    assert.ok(maxAbsDhu < 1e-4, `CPU vs Float32 GPU momentum divergence ${maxAbsDhu} >= 1e-4 m2/s`);
  });

  test('Grid resolution convergence & mass balance stability across LOW and MEDIUM tiers', () => {
    const lowSim = new HydroWaterSimulation({
      config: { qualityTier: 'LOW', spatialOrder: 2 },
      initialPoolElevationM: 64.0,
      tributaryInflowM3s: 120,
    });
    const medSim = new HydroWaterSimulation({
      config: { qualityTier: 'MEDIUM', spatialOrder: 2 },
      initialPoolElevationM: 64.0,
      tributaryInflowM3s: 120,
    });

    lowSim.setGateOpeningTarget('sluice_center', 60, true);
    medSim.setGateOpeningTarget('sluice_center', 60, true);

    for (let i = 0; i < 20; i++) {
      lowSim.step(0.05);
      medSim.step(0.05);
    }

    const snapLow = lowSim.getSnapshot();
    const snapMed = medSim.getSnapshot();

    assert.ok(Math.abs(snapLow.massBalance.relativeErrorPct) < 0.05);
    assert.ok(Math.abs(snapMed.massBalance.relativeErrorPct) < 0.05);
    assert.ok(snapMed.lastDtS <= snapLow.lastDtS + 1e-6);
    assert.ok(
      Math.abs(snapMed.reservoir.meanPoolElevationM - snapLow.reservoir.meanPoolElevationM) < 0.4
    );
  });

  test('GPU capability detector handles hardware, software fallback, and worker-less environments cleanly', () => {
    const webgpuCaps: ComputeCapabilities = {
      hasWebGPU: true,
      webGpuAdapterName: 'Apple M3 Pro',
      hasWebGL2: true,
      hasFloatColorBuffer: true,
      hasHalfFloatColorBuffer: true,
      isSoftwareRenderer: false,
      rendererName: 'ANGLE Metal',
      maxTextureSize: 16384,
      hasWebWorkers: true,
      hardwareConcurrency: 10,
    };

    assert.equal(selectComputeEngine('auto', 'HIGH', webgpuCaps).activeEngine, 'webgpu');
    assert.equal(selectComputeEngine('webgl2', 'HIGH', webgpuCaps).activeEngine, 'webgl2');

    const swiftCaps: ComputeCapabilities = {
      ...webgpuCaps,
      hasWebGPU: false,
      isSoftwareRenderer: true,
      rendererName: 'Google SwiftShader',
    };
    const swiftAuto = selectComputeEngine('auto', 'ULTRA', swiftCaps);
    assert.equal(swiftAuto.activeEngine, 'cpu-worker');
    assert.notEqual(swiftAuto.performanceWarning, null);

    const bareCaps: ComputeCapabilities = {
      ...swiftCaps,
      hasWebGL2: false,
      hasFloatColorBuffer: false,
      hasHalfFloatColorBuffer: false,
      hasWebWorkers: false,
    };
    const bareRes = selectComputeEngine('webgpu', 'ULTRA', bareCaps);
    assert.equal(bareRes.activeEngine, 'cpu-sync');
    assert.notEqual(bareRes.fallbackReason, null);
    assert.notEqual(bareRes.performanceWarning, null);
  });

  test('Scientific Esri ASCII raster & CSV telemetry exporters produce valid structured output', () => {
    const sim = new HydroWaterSimulation({ config: { qualityTier: 'LOW' } });
    sim.step(0.05);

    const ascDepth = exportFieldEsriAsciiGrid(sim.state, 'depth');
    const ascLines = ascDepth.trim().split('\n');
    assert.equal(ascLines[0], `ncols ${sim.state.spec.nx}`);
    assert.equal(ascLines[1], `nrows ${sim.state.spec.nz}`);
    assert.equal(ascLines.length, 6 + sim.state.spec.nz);

    const csv = exportTelemetryHistoryCsv(sim.getHistory());
    const csvLines = csv.trim().split('\n');
    assert.ok(csvLines[0].includes('mass_error_pct'));
    assert.ok(csvLines.length >= 2);
  });
});
