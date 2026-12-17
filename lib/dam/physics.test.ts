import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDepthFromVolume,
  calculateReservoirVolume,
  calculateLakeSurfaceArea,
  calculateSluiceDischarge,
  calculateSpillwayDischarge,
  calculateOvertoppingDischarge,
  calculateStructuralStability,
  evaluateHydraulicTelemetry,
  stepReservoirSimulation,
  DEFAULT_DAM_GEOMETRY,
  DEFAULT_HYDRAULIC_INPUTS,
} from './physics';

test('Hydrology: V(h) and inverse h(V) are mathematically consistent round-trips', () => {
  const depthsToTest = [5.0, 20.0, 45.0, 68.0, 75.0, 82.0];
  for (const depth of depthsToTest) {
    const volume = calculateReservoirVolume(depth);
    const recoveredDepth = calculateDepthFromVolume(volume);
    assert.ok(
      Math.abs(recoveredDepth - depth) < 0.05,
      `Depth mismatch for ${depth}m: got ${recoveredDepth}m`
    );
  }
});

test('Hydrology: surface area increases monotonically with depth in mountain basin', () => {
  const a20 = calculateLakeSurfaceArea(20);
  const a50 = calculateLakeSurfaceArea(50);
  const a80 = calculateLakeSurfaceArea(80);
  assert.ok(a50 > a20, 'Surface area should expand as water rises');
  assert.ok(a80 > a50, 'Surface area should expand further towards crest');
});

test('Hydraulics: low-level sluice orifice discharge scales with head and opening', () => {
  const geom = DEFAULT_DAM_GEOMETRY; // sluiceElevationM = 20.0
  // When depth is below sluice, discharge must be 0
  const below = calculateSluiceDischarge(15.0, geom, 100);
  assert.equal(below.qM3s, 0);
  assert.equal(below.velocityMps, 0);

  // When depth is 70m (head = 50m) and gate is 50% open vs 100% open
  const open50 = calculateSluiceDischarge(70.0, geom, 50);
  const open100 = calculateSluiceDischarge(70.0, geom, 100);
  assert.ok(open100.qM3s > open50.qM3s, '100% opening should produce more discharge than 50%');
  assert.ok(
    Math.abs(open100.qM3s / open50.qM3s - 2.0) < 0.1,
    'Discharge should be roughly double for double area'
  );
  // Velocity is Torricelli sqrt(2*g*H) ~ sqrt(2*9.81*50) ~ 31 m/s
  assert.ok(open100.velocityMps > 25 && open100.velocityMps < 35, 'Jet velocity should be ~30 m/s');
});

test('Hydraulics: spillway crest discharge activates only when water exceeds spillway crest', () => {
  const geom = DEFAULT_DAM_GEOMETRY;
  // Below crest
  const below = calculateSpillwayDischarge(geom.spillwayCrestM - 4.0, geom, 100);
  assert.equal(below.qM3s, 0);

  // Above crest (head = 4m)
  const above = calculateSpillwayDischarge(geom.spillwayCrestM + 4.0, geom, 100);
  assert.ok(above.qM3s > 50, 'Spillway should discharge water when above crest');
  assert.ok(above.velocityMps > 5, 'Spillway velocity should be positive');

  // Closed gates (0%)
  const closed = calculateSpillwayDischarge(geom.spillwayCrestM + 4.0, geom, 0);
  assert.equal(closed.qM3s, 0);
});

test('Hydraulics: emergency overtopping triggers when depth exceeds dam height', () => {
  const geom = DEFAULT_DAM_GEOMETRY;
  const normal = calculateOvertoppingDischarge(geom.damHeightM - 2.0, geom);
  assert.equal(normal.qM3s, 0);

  const over = calculateOvertoppingDischarge(geom.damHeightM + 1.5, geom);
  assert.ok(over.qM3s > 100, 'Overtopping should produce massive emergency flow');
  assert.equal(over.headM, 1.5);
});

test('Structural: hydrostatic pressure and factor of safety computations', () => {
  const geom = DEFAULT_DAM_GEOMETRY;
  const struct70 = calculateStructuralStability(70.0, geom);
  // Base pressure: rho * g * h = 1000 * 9.80665 * 70 = 686.46 kPa
  assert.ok(
    Math.abs(struct70.baseHydrostaticPressureKPa - 686.46) < 1.0,
    'Base pressure should be ~686.5 kPa'
  );
  // Total thrust F_H: 0.5 * 1000 * 9.80665 * 4900 * 150 = 3603.9 MN
  assert.ok(struct70.totalHorizontalThrustMN > 3000, 'Thrust force should be > 3000 MN');
  assert.ok(struct70.factorOfSafety > 1.2, 'Dam should have safe FOS at 70m depth');
});

test('Simulation Loop: RK4 step obeys conservation of mass dV/dt = Qin - Qout - Qloss', () => {
  const initialVol = 40000000; // ~40 million m3
  // Scenario A: Heavy inflow, closed gates -> volume must increase
  const fillInputs = {
    ...DEFAULT_HYDRAULIC_INPUTS,
    tributaryInflowM3s: 800,
    rainIntensityMmH: 40,
    sluiceGateOpenPct: 0,
    spillwayGateOpenPct: 0,
  };
  const stepFill = stepReservoirSimulation(initialVol, fillInputs, 60);
  assert.ok(
    stepFill.nextVolumeM3 > initialVol,
    'Reservoir volume must increase when inflow exceeds outflow'
  );

  // Scenario B: Zero inflow, open sluice -> volume must decrease
  const drainInputs = {
    ...DEFAULT_HYDRAULIC_INPUTS,
    tributaryInflowM3s: 0,
    rainIntensityMmH: 0,
    sluiceGateOpenPct: 100,
  };
  const stepDrain = stepReservoirSimulation(initialVol, drainInputs, 60);
  assert.ok(
    stepDrain.nextVolumeM3 < initialVol,
    'Reservoir volume must decrease when draining without inflow'
  );
});
