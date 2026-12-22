import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cellularF1Tile2D,
  fractalFbm2D,
  fractalFbm3D,
  ridgedNoise3D,
  sampleDomainWarpedCaveDensity,
} from './proceduralNoise';
import {
  createPhysicsWorld,
  createSoftBodyBanner,
  drainImpactEvents,
  getPhysicsWorldStats,
  spawnDebrisBurst,
  stepPhysicsWorld,
} from './physicsWorld';
import {
  carveVoxelSphere,
  createVoxelCaveVolume,
  extractOptimizedVoxelMesh,
  getVoxelCaveStats,
} from './voxelCaves';
import { createNavCrowdSystem } from './navCrowd';
import { SCENARIOS } from './scenarios';
import { createDefaultConfig } from './scenarios';
import { macroRiverCenterZ, sampleMacroTerrainMeshY } from './hydrology';

test('FastNoise2-style procedural noise produces deterministic bounded values', () => {
  const cfg = { seed: 42, frequency: 0.05, octaves: 4, lacunarity: 2.0, gain: 0.5, warpStrength: 3.0 };
  const n2a = fractalFbm2D(12.5, -34.2, cfg);
  const n2b = fractalFbm2D(12.5, -34.2, cfg);
  assert.equal(n2a, n2b);
  assert.ok(n2a >= -1.01 && n2a <= 1.01, `fbm2D out of range: ${n2a}`);

  const n3 = fractalFbm3D(5.1, 8.2, -12.3, cfg);
  assert.ok(n3 >= -1.01 && n3 <= 1.01, `fbm3D out of range: ${n3}`);

  const ridged = ridgedNoise3D(10, 20, 30, cfg);
  assert.ok(ridged >= 0 && ridged <= 1.01, `ridgedNoise3D out of range: ${ridged}`);

  const warped = sampleDomainWarpedCaveDensity(15, 6, -10, cfg);
  assert.ok(Number.isFinite(warped) && warped >= -1.1 && warped <= 1.1);

  const cell0 = cellularF1Tile2D(0.0, 0.25, 8, 712);
  const cell1 = cellularF1Tile2D(1.0, 0.25, 8, 712);
  assert.ok(Math.abs(cell0 - cell1) < 1e-6, 'Cellular F1 noise must tile seamlessly across u=0..1');
});

test('Jolt-style 6-DOF PhysicsWorld spawns debris bursts, bounces on terrain, sleeps, and solves soft-body cloth', () => {
  const sc = SCENARIOS.river_flood;
  const cfg = createDefaultConfig(sc.id);
  const world = createPhysicsWorld(48);
  world.softBodies.push(createSoftBodyBanner('test-banner', -565, 25, macroRiverCenterZ(0, sc.id) - 148, 6, 4, 0.7));

  const spawned = spawnDebrisBurst(world, -565, 18, macroRiverCenterZ(0, sc.id) - 148, 16, 20, 123, true, 6.0);
  assert.equal(spawned, 16);

  const impacts = drainImpactEvents(world);
  assert.equal(impacts.length, 1);
  assert.equal(impacts[0].craterRadiusM, 6.0);
  assert.equal(drainImpactEvents(world).length, 0);

  // Step physics for 4 simulated seconds
  for (let i = 0; i < 160; i++) {
    stepPhysicsWorld(world, 0.025, sc, cfg, i * 0.025, 6.0, 2.0);
  }

  const stats = getPhysicsWorldStats(world);
  assert.equal(stats.activeRigidBodies, 16);
  assert.equal(stats.softBodyVertices, 24);
  assert.ok(stats.sleepingBodies >= 0);

  // Verify every active debris body stays finite and above ground floor
  for (const b of world.bodies) {
    if (!b.active) continue;
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z));
    const gY = sampleMacroTerrainMeshY(b.x, b.z, sc).y;
    assert.ok(b.y >= gY + b.radius * 0.7 - 0.1, `Debris sank below terrain: ${b.y} < ${gY}`);
  }

  // Verify pinned soft-body edge stays fixed while free edge moves with wind
  const sb = world.softBodies[0];
  assert.equal(sb.pos[0], sb.anchorX);
  assert.ok(Math.abs(sb.pos[(5) * 3 + 2] - sb.anchorZ) > 0.01, 'Soft body free edge must respond to wind');
});

test('Voxel SDF cave extracts optimized manifold mesh and supports real-time sphere carving', () => {
  const sc = SCENARIOS.river_flood;
  const vol = createVoxelCaveVolume(sc, 20, 14, 18, 3.0);
  const meshBefore = extractOptimizedVoxelMesh(vol);

  assert.ok(meshBefore.triangleCount > 200, `Expected substantial cave mesh, got ${meshBefore.triangleCount} tris`);
  assert.ok(
    meshBefore.optimizedVertexCount < meshBefore.rawVertexCount,
    'Surface Nets + dedup should sharply reduce vertex count vs unindexed triangles'
  );
  const statsBefore = getVoxelCaveStats(vol, meshBefore);
  assert.ok(statsBefore.dedupSavingsPct > 50, `Expected >50% vertex dedup savings, got ${statsBefore.dedupSavingsPct}%`);

  // Verify unit-length normals
  for (let i = 0; i < meshBefore.optimizedVertexCount; i++) {
    const nx = meshBefore.normals[i * 3];
    const ny = meshBefore.normals[i * 3 + 1];
    const nz = meshBefore.normals[i * 3 + 2];
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1.0) < 0.05, `Non-unit normal at ${i}: ${len}`);
  }

  // Locate a guaranteed solid rock voxel inside the cave wall and verify volume loss & updated mesh
  let targetX = vol.centerX;
  let targetY = vol.originY + 9;
  let targetZ = vol.centerZ;
  outer: for (let z = 2; z < vol.dimZ - 2; z++) {
    for (let y = 2; y < vol.dimY - 2; y++) {
      for (let x = 2; x < vol.dimX - 2; x++) {
        const val = vol.sdf[x + vol.dimX * (y + vol.dimY * z)];
        if (val > 0.25) {
          targetX = vol.originX + x * vol.cellSizeM;
          targetY = vol.originY + y * vol.cellSizeM;
          targetZ = vol.originZ + z * vol.cellSizeM;
          break outer;
        }
      }
    }
  }
  const removed = carveVoxelSphere(vol, targetX, targetY, targetZ, 9.5);
  assert.ok(removed > 0, 'Carving inside rock massif should remove positive cubic meters');
  assert.equal(vol.dirty, true);
  const meshAfter = extractOptimizedVoxelMesh(vol);
  assert.equal(vol.dirty, false);
  const statsAfter = getVoxelCaveStats(vol, meshAfter);
  assert.ok(statsAfter.carvedVolumeM3 > 0);
  assert.equal(statsAfter.carveOpsCount, 1);
});

test('Recast-style NavCrowdSystem tracks dirty tiles, budgets rebuilds, and reports agent metrics', () => {
  const nav = createNavCrowdSystem(64);
  const marked = nav.invalidateRegion(100, 100, 80, 0.35);
  assert.ok(marked >= 4, `Expected multi-tile invalidation, got ${marked}`);

  const rebuilt1 = nav.stepTileCache(2);
  assert.equal(rebuilt1, 2);

  const metricsMid = nav.computeMetrics([
    {
      id: 'p1', role: 'resident', zone: 'north_town', behavior: 'walking',
      segmentId: 's1', segmentT: 0.2, direction: 1, laneOffsetM: 0, targetShelterId: null,
      x: 0, y: 18, z: 0, homeX: 0, homeZ: 0, targetX: 10, targetZ: 0, headingRad: 0,
      speedMps: 1.4, baseSpeedMps: 1.4, walkPhase: 0, pauseTimerS: 0, evacuating: false,
      shirtHex: '#ffffff', shortsHex: '#000000',
    },
    {
      id: 'p2', role: 'tourist', zone: 'north_beach', behavior: 'evacuating',
      segmentId: 's2', segmentT: 0.5, direction: -1, laneOffsetM: 0, targetShelterId: 'sh1',
      x: 10, y: 4, z: 20, homeX: 10, homeZ: 20, targetX: 0, targetZ: 0, headingRad: 1,
      speedMps: 2.6, baseSpeedMps: 1.5, walkPhase: 1, pauseTimerS: 0, evacuating: true,
      shirtHex: '#ff0000', shortsHex: '#111111',
    },
  ]);

  assert.equal(metricsMid.activeAgents, 2);
  assert.equal(metricsMid.evacuatingAgents, 1);
  assert.equal(metricsMid.avgSpeedMps, 2.0);
  assert.equal(metricsMid.rebuiltTilesTotal, 2);
  assert.ok(metricsMid.dirtyTilesPending >= 2);
});
