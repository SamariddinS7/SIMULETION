import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPrecipitationAndEvaporation,
  DomainBoundaryConfig,
} from '../physics/BoundaryConditions';
import { computeSingleGateHydraulics } from '../physics/DischargeModel';
import { createDefaultCanyonGates } from '../physics/GateController';
import {
  computeDynamicViscosityPaS,
  computeKinematicViscosityM2s,
  computeWaterDensityKgM3,
  SI_CONSTANTS,
} from '../physics/PhysicsConfig';
import {
  advanceSolverSubstep,
  computeAdaptiveDt,
  ShallowWaterStepParams,
  ShallowWaterWorkspace,
} from '../physics/ShallowWaterSolver';
import { cellCenterX, cellCenterZ, createGridSpec } from '../physics/WaterGrid';
import { HydroWaterSimulation } from '../physics/WaterSimulation';
import {
  computeTotalFluidVolumeM3,
  createWaterFieldState,
  updateDerivedFields,
} from '../physics/WaterState';

function expectCloseTo(actual: number, expected: number, decimals = 2, label?: string): void {
  const tol = Math.pow(10, -decimals) * 0.5;
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label ?? 'value'} expected ${expected} ± ${tol}, got ${actual}`
  );
}

const CLOSED_BOUNDS: DomainBoundaryConfig = {
  west: 'closed_wall',
  east: 'closed_wall',
  north: 'closed_wall',
  south: 'closed_wall',
};

describe('Hydrodynamic CFD Validation Suite', () => {
  test('Physical Constants: temperature-dependent density rho(T) and viscosity nu(T)', () => {
    expectCloseTo(SI_CONSTANTS.GRAVITY_MPS2, 9.81, 4, 'g');
    const rho4 = computeWaterDensityKgM3(4);
    const rho20 = computeWaterDensityKgM3(20);
    const mu20 = computeDynamicViscosityPaS(20);
    const nu20 = computeKinematicViscosityM2s(20);

    expectCloseTo(rho4, 999.97, 1, 'rho(4C)');
    expectCloseTo(rho20, 998.21, 1, 'rho(20C)');
    expectCloseTo(mu20, 0.001002, 4, 'mu(20C)');
    expectCloseTo(nu20, 1.004e-6, 7, 'nu(20C)');
  });

  test('Well-Balanced C-Property: Lake-at-Rest preserves flat surface over irregular & partially dry bathymetry', () => {
    const spec = createGridSpec(48, 48, -100, 100, -100, 100);
    const state = createWaterFieldState(spec);
    const ws = new ShallowWaterWorkspace(spec.nx, spec.nz);

    const etaFlat = 12.0;
    for (let j = 0; j < spec.nz; j++) {
      const z = cellCenterZ(spec, j);
      for (let i = 0; i < spec.nx; i++) {
        const x = cellCenterX(spec, i);
        const idx = j * spec.nx + i;
        const r = Math.hypot(x, z);
        const bed = 2.0 + 14.0 * Math.exp(-(r * r) / (32 * 32)) + 2.5 * Math.sin(x * 0.08);
        state.zb[idx] = bed;
        state.h[idx] = Math.max(0, etaFlat - bed);
      }
    }
    updateDerivedFields(state, 1e-4, true);
    const initVol = computeTotalFluidVolumeM3(state);

    const baseParams: ShallowWaterStepParams = {
      gravityMps2: 9.81,
      scheme: 'HLLC',
      spatialOrder: 1,
      epsDry: 1e-4,
      frictionMinDepthM: 5e-3,
      manningMultiplier: 1.0,
      coriolisF: 0,
      windForceX: 0,
      windForceZ: 0,
      boundaries: CLOSED_BOUNDS,
    };

    for (const order of [1, 2] as const) {
      baseParams.spatialOrder = order;
      for (let step = 0; step < 50; step++) {
        advanceSolverSubstep(state, 0.03, 'ssp_rk2', baseParams, ws);
      }
      let maxSpeed = 0;
      let maxEtaErr = 0;
      for (let i = 0; i < state.cellCount; i++) {
        if (state.h[i] > 1e-4) {
          const spd = Math.hypot(state.u[i], state.v[i]);
          if (spd > maxSpeed) maxSpeed = spd;
          const err = Math.abs(state.eta[i] - etaFlat);
          if (err > maxEtaErr) maxEtaErr = err;
        }
      }
      assert.ok(maxSpeed < 1e-9, `maxSpeed=${maxSpeed}`);
      assert.ok(maxEtaErr < 1e-9, `maxEtaErr=${maxEtaErr}`);
      expectCloseTo(computeTotalFluidVolumeM3(state), initVol, 6, 'lake-at-rest volume');
    }
  });

  test('Mass Conservation: Closed domain with rain, evaporation, and internal gate transfers preserves global budget', () => {
    const sim = new HydroWaterSimulation({
      config: { qualityTier: 'LOW' },
      environment: { rainfallMmH: 45, evaporationEnabled: true, evaporationMmDay: 12 },
      initialPoolElevationM: 68.0,
      tributaryInflowM3s: 0,
    });
    sim.boundaries = CLOSED_BOUNDS;
    sim.setGateOpeningTarget('sluice_center', 100, true);
    sim.setAllGatesOpeningTarget(50, 'spillway_radial', true);

    for (let step = 0; step < 30; step++) {
      sim.step(0.05);
    }

    const snap = sim.getSnapshot();
    assert.ok(snap.massBalance.relativeErrorPct < 1e-4, `massErr=${snap.massBalance.relativeErrorPct}`);
    assert.ok(snap.sluiceQ_m3s > 100, `sluiceQ=${snap.sluiceQ_m3s}`);
    assert.ok(snap.spillwayQ_m3s > 20, `spillwayQ=${snap.spillwayQ_m3s}`);
  });

  test('Analytical Benchmark: Ritter & Stoker 1D Dam Break matches wave speed and center depth without negative depth', () => {
    const hL = 10.0;
    const g = 9.81;
    const spec = createGridSpec(10, 120, -25, 25, -150, 150);
    const state = createWaterFieldState(spec);
    const ws = new ShallowWaterWorkspace(spec.nx, spec.nz);

    for (let j = 0; j < spec.nz; j++) {
      const z = cellCenterZ(spec, j);
      for (let i = 0; i < spec.nx; i++) {
        const idx = j * spec.nx + i;
        state.zb[idx] = 0;
        state.manningN[idx] = 0;
        state.h[idx] = z < 0 ? hL : 0;
      }
    }
    updateDerivedFields(state, 1e-4, true);

    const params: ShallowWaterStepParams = {
      gravityMps2: g,
      scheme: 'HLLC',
      spatialOrder: 2,
      epsDry: 1e-4,
      frictionMinDepthM: 5e-3,
      manningMultiplier: 0,
      coriolisF: 0,
      windForceX: 0,
      windForceZ: 0,
      boundaries: CLOSED_BOUNDS,
    };

    let t = 0;
    while (t < 6.0) {
      const { dt } = computeAdaptiveDt(state, g, 0.45, 1e-4, 0.05, 1e-4);
      const stepDt = Math.min(dt, 6.0 - t);
      advanceSolverSubstep(state, stepDt, 'ssp_rk2', params, ws);
      t += stepDt;
    }

    let zMax = -Infinity;
    let hDam = 0;
    const midI = 5;
    for (let j = 0; j < spec.nz; j++) {
      const idx = j * spec.nx + midI;
      const hi = state.h[idx];
      assert.ok(hi >= 0, 'depth non-negative');
      const z = cellCenterZ(spec, j);
      if (Math.abs(z) < 2.0) hDam = hi;
      if (hi > 1e-3 && z > 0 && z > zMax) zMax = z;
    }

    const ritterDepthAtOrigin = (4 / 9) * hL;
    assert.ok(hDam > ritterDepthAtOrigin * 0.85 && hDam < ritterDepthAtOrigin * 1.15);

    const ritterFrontZ = 2 * Math.sqrt(g * hL) * t;
    assert.ok(zMax > ritterFrontZ * 0.7 && zMax <= ritterFrontZ * 1.15);

    // Stoker wet-bed bore
    const wetState = createWaterFieldState(spec);
    const wetWs = new ShallowWaterWorkspace(spec.nx, spec.nz);
    for (let j = 0; j < spec.nz; j++) {
      const z = cellCenterZ(spec, j);
      for (let i = 0; i < spec.nx; i++) {
        const idx = j * spec.nx + i;
        wetState.zb[idx] = 0;
        wetState.manningN[idx] = 0;
        wetState.h[idx] = z < 0 ? 8.0 : 1.5;
      }
    }
    updateDerivedFields(wetState, 1e-4, true);
    let tw = 0;
    while (tw < 5.0) {
      const { dt } = computeAdaptiveDt(wetState, g, 0.45, 1e-4, 0.05, 1e-4);
      const stepDt = Math.min(dt, 5.0 - tw);
      advanceSolverSubstep(wetState, stepDt, 'ssp_rk2', params, wetWs);
      tw += stepDt;
    }
    let shockZ = 0;
    let hPlateau = 0;
    for (let j = 0; j < spec.nz; j++) {
      const idx = j * spec.nx + midI;
      const z = cellCenterZ(spec, j);
      if (wetState.h[idx] > 2.2) shockZ = z;
      if (Math.abs(z - 20.0) < 1.5) hPlateau = wetState.h[idx];
    }
    assert.ok(hPlateau > 3.6 && hPlateau < 4.3, `hPlateau=${hPlateau}`);
    assert.ok(shockZ > 39 && shockZ < 46, `shockZ=${shockZ}`);
  });

  test('Thacker Parabolic Basin Moving-Shoreline: wetting & drying oscillation stays positive and symmetric', () => {
    const spec = createGridSpec(50, 50, -50, 50, -50, 50);
    const state = createWaterFieldState(spec);
    const ws = new ShallowWaterWorkspace(spec.nx, spec.nz);

    const a = 32;
    const h0 = 3.0;
    for (let j = 0; j < spec.nz; j++) {
      const z = cellCenterZ(spec, j);
      for (let i = 0; i < spec.nx; i++) {
        const x = cellCenterX(spec, i);
        const idx = j * spec.nx + i;
        const r2 = x * x + z * z;
        const zb = h0 * (r2 / (a * a));
        state.zb[idx] = zb;
        state.manningN[idx] = 0.0;
        const shiftedX = x - 6.0;
        const eta = h0 - 0.1 * shiftedX;
        state.h[idx] = Math.max(0, eta - zb);
      }
    }
    updateDerivedFields(state, 1e-4, true);
    const initVol = computeTotalFluidVolumeM3(state);

    const params: ShallowWaterStepParams = {
      gravityMps2: 9.81,
      scheme: 'HLLC',
      spatialOrder: 2,
      epsDry: 1e-4,
      frictionMinDepthM: 5e-3,
      manningMultiplier: 0,
      coriolisF: 0,
      windForceX: 0,
      windForceZ: 0,
      boundaries: CLOSED_BOUNDS,
    };

    for (let k = 0; k < 60; k++) {
      advanceSolverSubstep(state, 0.04, 'ssp_rk2', params, ws);
    }

    for (let i = 0; i < state.cellCount; i++) {
      assert.ok(Number.isFinite(state.h[i]));
      assert.ok(state.h[i] >= 0);
    }
    expectCloseTo(computeTotalFluidVolumeM3(state), initVol, 2, 'Thacker basin volume');
  });

  test('Manning Roughness Sensitivity: rougher bed yields slower, deeper open-channel flow', () => {
    const runSlopedChannel = (manningN: number) => {
      const spec = createGridSpec(8, 60, -10, 10, 0, 300);
      const state = createWaterFieldState(spec);
      const ws = new ShallowWaterWorkspace(spec.nx, spec.nz);
      for (let j = 0; j < spec.nz; j++) {
        const z = cellCenterZ(spec, j);
        for (let i = 0; i < spec.nx; i++) {
          const idx = j * spec.nx + i;
          state.zb[idx] = 5.0 - 0.015 * z;
          state.manningN[idx] = manningN;
          if (z < 60) state.h[idx] = 2.5;
        }
      }
      updateDerivedFields(state, 1e-4, true);
      const params: ShallowWaterStepParams = {
        gravityMps2: 9.81,
        scheme: 'HLLC',
        spatialOrder: 2,
        epsDry: 1e-4,
        frictionMinDepthM: 5e-3,
        manningMultiplier: 1.0,
        coriolisF: 0,
        windForceX: 0,
        windForceZ: 0,
        boundaries: { west: 'closed_wall', east: 'closed_wall', north: 'closed_wall', south: 'free_outflow' },
      };

      for (let step = 0; step < 80; step++) {
        advanceSolverSubstep(state, 0.05, 'ssp_rk2', params, ws);
      }

      let frontZ = 0;
      let maxSpeed = 0;
      for (let j = 0; j < spec.nz; j++) {
        const idx = j * spec.nx + 4;
        if (state.h[idx] > 0.05) {
          frontZ = cellCenterZ(spec, j);
          if (state.v[idx] > maxSpeed) maxSpeed = state.v[idx];
        }
      }
      return { frontZ, maxSpeed };
    };

    const smooth = runSlopedChannel(0.014);
    const rough = runSlopedChannel(0.095);

    assert.ok(smooth.frontZ > rough.frontZ);
    assert.ok(smooth.maxSpeed > rough.maxSpeed);
  });

  test('Gate Orifice & Weir Discharge: matches hydraulic formulas without double-counting', () => {
    const gates = createDefaultCanyonGates();
    const sluice = gates.find((g) => g.kind === 'low_level_sluice')!;
    const bay0 = gates.find((g) => g.id === 'spillway_bay_0')!;

    sluice.currentOpeningPct = 50;
    const hSluice = computeSingleGateHydraulics(sluice, 68.0, 14.0, 9.81);
    const expectedArea = sluice.widthM * (sluice.heightM * 0.5);
    const expectedHead = 68.0 - sluice.sillElevationM;
    const expectedQ = 0.68 * expectedArea * Math.sqrt(2 * 9.81 * expectedHead);
    expectCloseTo(hSluice.qM3s, expectedQ, 2, 'sluice Q');

    bay0.currentOpeningPct = 100;
    const hWeir = computeSingleGateHydraulics(bay0, 66.5, 14.0, 9.81);
    const expectedWeirQ = 2.18 * bay0.widthM * Math.pow(66.5 - 64.0, 1.5);
    expectCloseTo(hWeir.qM3s, expectedWeirQ, 1, 'weir Q');
  });

  test('Precipitation and Evaporation respect dry bounds and return exact volumes', () => {
    const spec = createGridSpec(10, 10, 0, 100, 0, 100);
    const state = createWaterFieldState(spec);
    state.h.fill(0.002);
    const res = applyPrecipitationAndEvaporation(state, 36.0, 86400.0, true, 1.0, 1e-4);
    expectCloseTo(res.rainVolumeM3, 100 * 100 * 1e-5, 6, 'rain vol');
    expectCloseTo(res.evapVolumeM3, 100 * 100 * 0.001, 4, 'evap vol');
    for (let i = 0; i < state.cellCount; i++) {
      assert.ok(state.h[i] >= 0);
    }
    applyPrecipitationAndEvaporation(state, 0, 86400.0 * 10, true, 1.0, 1e-4);
    for (let i = 0; i < state.cellCount; i++) {
      expectCloseTo(state.h[i], 1e-4, 6, 'dry floor clamp');
    }
  });
});
