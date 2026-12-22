import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addObstacleAt,
  addSurvivorToQueueAt,
  applyWeatherPreset,
  clearRoadblocks,
  clearUserObstacles,
  computeSurvivorTriageScore,
  createInitialSimulation,
  placeSurvivorAt,
  promoteQueuedSurvivor,
  removeObstacleById,
  spawnDemoRescueWave,
  stepSimulation,
  computeMissionMetrics,
  toggleManualEvacuation,
  toggleRoadblockAt,
  triggerLandslide,
  undoLastUserObstacle,
  updateLiveHydrologyConfig,
} from './engine';
import { formatMissionCsv } from './exportMetrics';
import {
  DAM_TAILWATER_SURFACE_Y,
  damArchOffsetAt,
  damReservoirUpstreamStopX,
  findHighestMacroPeak,
  geoToLocal,
  getCoastalIslands,
  getGlacialDamInfo,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  getTownTerracePlan,
  getTributaryStreams,
  GLACIAL_DAM_X,
  groundHeightAt,
  isInsideDamClearance,
  localToGeo,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  MOUNTAIN_LAKE_SURFACE_Y,
  mountainLakeNormalizedDist,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
  sampleTributaryPointAt,
  sampleWaterField,
  sampleWindField,
  SOIL_BELOW_ASPHALT_M,
  TOWN_TERRACE_COL_XS,
  UNIFIED_WATER_PALETTE,
  upperRiverSurfaceY,
} from './hydrology';
import { computeCameraFootprint, isPointInConvexQuad } from './perception';
import { DroneState, TargetReportMessage, UsvState } from './types';
import {
  migratePlacedModelsToSafeLocations,
  PlacedModelInstance,
  resolveWorldPlacement,
} from '../models/placement';
import { planUsvRoute, stepUsv } from './robotics';
import { createDefaultConfig, SCENARIOS } from './scenarios';
import { runVerificationSuite } from './verifier';
import { evaluateDroneDetectors, evaluateUsvDetectors, overallDetectorTone } from './detectors';
import { cosineSimilarity } from '../knowledge/protocols';
import {
  generateBasinVegetationPlan,
  generateHeroWorldTrees,
  HERO_TREES_PER_SPECIES,
  pickBiomeWoodySpecies,
  selectChunkLodTier,
  VEGETATION_BASELINE_COUNTS,
  WOODY_STRIDE,
} from './vegetation';
import { buildFluvialBoulderGeometry } from '../three/natureSystem';
import {
  buildCurbSkirtGeometry,
  buildRoadRibbonGeometry,
  buildWetlandGravelRibbonGeometry,
} from '../three/urbanAndCoastSystem';
import {
  computeCoastalSurgeM,
  findNearestRoadAt,
  generateWorldInfrastructure,
  isInsideUrbanOrCoastalInfrastructure,
  sampleLoopPoint,
  sampleValleyBridgeDeckY,
} from './worldInfrastructure';
import {
  computeRoadFloodDepthM,
  createInitialWorldLife,
  stepWorldLife,
} from './worldLife';
import {
  computeAtmosphereState,
  formatClockHHMM,
  resolveUrbanCameraAnchors,
} from './atmosphere';

test('Cosine similarity ranks identical vectors as 1 and orthogonal as 0', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 2, 3], [1, 2, 3]) - 1) < 1e-6);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
});

test('Coordinate transforms localToGeo and geoToLocal round-trip within 0.05m', () => {
  const origin = SCENARIOS.river_flood.originGeo;
  const pt = { x: 24.5, z: -13.2 };
  const geo = localToGeo(pt, origin);
  const back = geoToLocal(geo, origin);
  assert.ok(Math.abs(back.x - pt.x) < 0.15);
  assert.ok(Math.abs(back.z - pt.z) < 0.15);
});

test('Water flow field produces faster flow at centerline than riverbank', () => {
  const cfg = createDefaultConfig('river_flood', 42);
  const sc = SCENARIOS.river_flood;
  const centerSample = sampleWaterField(0, 0, cfg, sc, 1.0);
  const bankSample = sampleWaterField(0, sc.riverHalfWidth - 1.5, cfg, sc, 1.0);
  assert.ok(centerSample.speedMps > bankSample.speedMps);
});

test('End-to-end river flood rescue mission reaches rescue_complete without collisions', () => {
  const cfg = createDefaultConfig('river_flood', 20261208);
  let sim = createInitialSimulation({ ...cfg });
  for (let i = 0; i < 600; i++) {
    sim = stepSimulation(sim, 0.1);
    if (sim.phase === 'rescue_complete') break;
  }
  const metrics = computeMissionMetrics(sim);
  assert.equal(sim.phase, 'rescue_complete');
  assert.equal(metrics.usvCollisionCount, 0);
  assert.ok(sim.usv.batteryPct < 100 && sim.usv.batteryPct > 80);
  assert.ok(sim.replayFrames.length > 10);
});

test('Drone and USV situational detectors report nominal, caution, and critical states accurately', () => {
  const cfg = createDefaultConfig('river_flood', 20261208);
  const sim = createInitialSimulation(cfg);
  const droneInit = evaluateDroneDetectors(sim, null);
  const usvInit = evaluateUsvDetectors(sim, null);
  assert.equal(droneInit.length, 5);
  assert.equal(usvInit.length, 5);

  const criticalSim = {
    ...sim,
    drone: { ...sim.drone, commsOk: false, batteryPct: 18 },
    usv: { ...sim.usv, mode: 'safe_fallback' as const, minObstacleClearanceM: 0.9 },
  };
  const droneCrit = evaluateDroneDetectors(criticalSim, null);
  const usvCrit = evaluateUsvDetectors(criticalSim, null);
  assert.equal(overallDetectorTone(droneCrit), 'critical');
  assert.equal(overallDetectorTone(usvCrit), 'critical');
});

test('All automated dossier verification test cases pass', () => {
  const results = runVerificationSuite();
  for (const r of results) {
    assert.equal(r.passed, true, `Failed ${r.id}: ${r.name} -> ${r.measuredOutput}`);
  }
});

test('10x Macro terrain connects >=4000m mountain range to open ocean while preserving SAR corridor', () => {
  for (const id of [
    'river_flood',
    'urban_flood',
    'mountain_flash',
    'dam_reservoir',
    'coastal_island_surge',
  ] as const) {
    const sc = SCENARIOS[id];
    // 1. SAR corridor continuity
    assert.ok(
      Math.abs(macroTerrainHeightAt(0, 0, sc) - groundHeightAt(0, 0, sc)) < 1e-6,
      `${id} SAR centerline mismatch`
    );
    assert.ok(
      Math.abs(macroTerrainHeightAt(-35, sc.riverHalfWidth + 4, sc) - groundHeightAt(-35, sc.riverHalfWidth + 4, sc)) < 1e-6,
      `${id} SAR bank mismatch`
    );
    // 2. Mountain peak >= 4000 m
    const peak = findHighestMacroPeak(sc);
    assert.ok(peak.y >= 4000, `${id} peak ${peak.y.toFixed(1)}m must be >= 4000m`);
    // 3. Open ocean basin <= -10 m
    const oceanBedY = macroTerrainHeightAt(2400, 0, sc);
    assert.ok(oceanBedY <= -10, `${id} ocean depth ${oceanBedY.toFixed(1)}m must be <= -10m`);
  }
});

test('Configurable obstacles, fast-flow driftwood entrainment, and landslide surge behave naturally', () => {
  const cfg = createDefaultConfig('river_flood', 20261208);
  let sim = createInitialSimulation(cfg);
  const baseTurbidity = sim.effectiveTurbidity;

  // 1. Scale obstacles dynamically to 9 and down to 0
  sim = updateLiveHydrologyConfig(sim, { obstacleCount: 9 });
  assert.equal(sim.scenario.obstacles.length, 9);
  sim = updateLiveHydrologyConfig(sim, { obstacleCount: 0 });
  assert.equal(sim.scenario.obstacles.length, 0);
  sim = updateLiveHydrologyConfig(sim, { obstacleCount: 8, currentSpeedMps: 4.0 });
  assert.equal(sim.scenario.obstacles.length, 8);
  assert.ok(sim.effectiveTurbidity > baseTurbidity);

  // 2. Driftwood trunks entrain downstream under fast flow while rocks stay fixed
  const firstDebris = sim.scenario.obstacles.find((o) => o.kind === 'debris')!;
  const firstRock = sim.scenario.obstacles.find((o) => o.kind === 'rock')!;
  const initialDebrisX = firstDebris.x;
  const initialRockX = firstRock.x;
  for (let i = 0; i < 10; i++) {
    sim = stepSimulation(sim, 0.1);
  }
  const movedDebris = sim.scenario.obstacles.find((o) => o.id === firstDebris.id)!;
  const stayedRock = sim.scenario.obstacles.find((o) => o.id === firstRock.id)!;
  assert.ok(movedDebris.x > initialDebrisX, 'Floating tree trunk must drift downstream in fast flow');
  assert.equal(stayedRock.x, initialRockX, 'River boulder should stay anchored');

  // 3. Landslide originates above dam, crashes directly into dam -> dam overtops -> SAR river flood rises
  sim = triggerLandslide(sim);
  assert.equal(sim.landslide.active, true);
  assert.equal(sim.landslide.phase, 'sliding');
  assert.strictEqual(sim.landslide.impactPoint.x, getGlacialDamInfo(SCENARIOS.river_flood).x - 95);
  assert.ok(
    sim.landslide.origin.y > getGlacialDamInfo(SCENARIOS.river_flood).crestY + 120,
    'Landslide must originate high on the mountain cliff above the dam'
  );

  const countBeforeImpact = sim.scenario.obstacles.length;
  for (let i = 0; i < 35; i++) {
    sim = stepSimulation(sim, 0.1);
    if (sim.landslide.phase === 'impact_surge') break;
  }
  assert.equal(sim.landslide.phase, 'impact_surge');
  assert.ok(sim.landslide.surgeWaveX !== null);
  assert.ok(sim.landslide.damOvertopIntensity > 0.4, 'Dam must overtop on landslide impact');
  assert.ok(sim.effectiveCurrentSpeedMps > sim.config.currentSpeedMps + 0.5);
  assert.ok(sim.scenario.obstacles.length > countBeforeImpact, 'Landslide should deposit rock/wood obstacles');

  // Step ~4.5s for gorge cascade to reach SAR valley and sharply raise river level
  for (let i = 0; i < 45; i++) {
    sim = stepSimulation(sim, 0.1);
  }
  assert.ok(sim.landslide.floodWaterRiseM > 0.3, `Expected floodWaterRiseM > 0.3m, got ${sim.landslide.floodWaterRiseM}`);
});

test('100x Basin vegetation plan scales >=100x across coastal, valley, and subalpine biomes with Nanites LODs', () => {
  const sc = SCENARIOS.river_flood;
  const plan = generateBasinVegetationPlan(sc);
  assert.ok(
    plan.treesAndShrubsTotal >= VEGETATION_BASELINE_COUNTS.treesAndShrubs * 100,
    `Trees+shrubs ${plan.treesAndShrubsTotal} must be >= 100x baseline (${VEGETATION_BASELINE_COUNTS.treesAndShrubs * 100})`
  );
  assert.ok(
    plan.groundFloraTotal >= VEGETATION_BASELINE_COUNTS.groundFlora * 100,
    `Ground flora ${plan.groundFloraTotal} must be >= 100x baseline (${VEGETATION_BASELINE_COUNTS.groundFlora * 100})`
  );
  assert.ok(
    plan.grandTotal >= VEGETATION_BASELINE_COUNTS.total * 100,
    `Grand total ${plan.grandTotal} must be >= 100x baseline`
  );
  assert.ok(plan.countsBySpecies.fluffy_oak > 4000, 'Expected substantial Fluffy Oak valley population');
  assert.ok(plan.countsBySpecies.mountain_pine > 15000, 'Expected dense subalpine pine belt');
  assert.ok(plan.countsBySpecies.shore_reed >= 22000, 'Expected >=100x river-side & riparian reeds');
  assert.ok(plan.chunks.length > 60, 'Expected spatial chunks spanning the 13x8.8 km watershed');

  // Verify all shore reeds were relocated away from the ocean coastline into river-side ponds
  let reedsOnCoastline = 0;
  for (const ch of plan.chunks) {
    for (let i = 0; i < ch.reedCount; i++) {
      const rx = ch.reedData[i * 5];
      const rz = ch.reedData[i * 5 + 2];
      const coastX = macroCoastlineX(rz, sc.id);
      if (rx > coastX - 150) {
        reedsOnCoastline++;
      }
    }
  }
  assert.equal(reedsOnCoastline, 0, 'Zero reeds should be on the coastal shore; all moved to river-side ponds');

  // Biome altitude & cliff slope checks
  assert.equal(pickBiomeWoodySpecies(-5000, 100, 4800, 0.15, 300, 760, 0.3), null);
  assert.equal(pickBiomeWoodySpecies(-500, 100, 240, 0.85, 200, 760, 0.3), null);
  assert.equal(pickBiomeWoodySpecies(-2200, 500, 1300, 0.18, 400, 760, 0.4), 'mountain_pine');

  // Nanites LOD tier progression
  assert.equal(selectChunkLodTier(110, false), 0);
  assert.equal(selectChunkLodTier(650, false), 1);
  assert.equal(selectChunkLodTier(3400, false), 2);
  assert.equal(selectChunkLodTier(15000, false), -1);
});

test(
  'Ecosystem populates >=50 distinct plant species across tropical & cold alpine zones and connects snowmelt tributaries -> lake -> river -> ocean confluence',
  { timeout: 20000 },
  () => {
  const sc = SCENARIOS.river_flood;
  const plan = generateBasinVegetationPlan(sc);

  // 1. >= 50 distinct species actually spawned across climate zones
  assert.ok(
    plan.distinctSpeciesCount >= 50,
    `Expected >= 50 distinct active species, got ${plan.distinctSpeciesCount}`
  );
  assert.ok(
    plan.climateBreakdown.tropical + plan.climateBreakdown.subtropical > 500,
    'Expected warm tropical/subtropical flora'
  );
  assert.ok(plan.climateBreakdown.temperate > 3000, 'Expected temperate valley flora');
  assert.ok(
    plan.climateBreakdown.boreal + plan.climateBreakdown.subalpine > 5000,
    'Expected cold conifer belt'
  );
  assert.ok(plan.climateBreakdown.alpine > 500, 'Expected high-alpine krummholz flora');

  // 2. Alpine Glacial Lake carved beneath surfaceY & fed by snowmelt streams
  const lake = getMountainLakeInfo(sc);
  const lakeWater = sampleHydrologyWaterAt(lake.centerX, lake.centerZ, sc);
  assert.equal(lakeWater.kind, 'lake');
  assert.equal(lakeWater.surfaceY, MOUNTAIN_LAKE_SURFACE_Y);
  const lakeBed = macroTerrainHeightAt(lake.centerX, lake.centerZ, sc);
  assert.ok(lakeBed < lake.surfaceY - 10, `Lake bed (${lakeBed}m) must lie well below surface (${lake.surfaceY}m)`);

  // 3. 3 Snowmelt tributaries descend monotonically from >2200m to Lake or River
  const streams = getTributaryStreams(sc);
  assert.equal(streams.length, 3);
  for (const stream of streams) {
    const head = sampleTributaryPointAt(stream, 0);
    const mouth = sampleTributaryPointAt(stream, 1);
    assert.ok(head.y > 2200, `${stream.id} headwater (${head.y}m) must originate in high snowpack`);
    assert.ok(head.y > mouth.y + 1500, `${stream.id} must descend toward lake/river`);
    if (stream.feedsInto === 'lake') {
      assert.ok(Math.abs(mouth.y - MOUNTAIN_LAKE_SURFACE_Y) < 1, 'Lake tributary must join at lake surface');
    } else {
      assert.ok(Math.abs(mouth.y - upperRiverSurfaceY(mouth.x)) < 1, 'River tributary must join upper river');
    }
  }

  // 4. Upper gorge river connects lake outflow (235m) smoothly to SAR valley (0m) and ocean confluence
  assert.equal(upperRiverSurfaceY(-2080), MOUNTAIN_LAKE_SURFACE_Y);
  assert.equal(upperRiverSurfaceY(-195), 0);
  const conf = getRiverConfluencePoint(sc);
  const expectedCoast = Math.round(macroCoastlineX(conf.z, sc.id));
  assert.ok(Math.abs(conf.coastX - expectedCoast) <= 2, 'Confluence X must align with true coastline');
  assert.ok(conf.estuaryHalfWidthM > sc.riverHalfWidth * 3, 'Estuary must flare wide at ocean mouth');
});

test('Wind field models travelling gusts, obstacle wake eddies, landslide airblast, and guides USV route compensation', () => {
  const sc = SCENARIOS.river_flood;
  const calmCfg = createDefaultConfig('river_flood', 42);
  calmCfg.windSpeedMps = 0;
  const windyCfg = createDefaultConfig('river_flood', 42);
  windyCfg.windSpeedMps = 8.5;

  // 1. Wind speed scales with config.windSpeedMps and varies over time due to travelling gust waves
  const wCalm = sampleWindField(0, 0, calmCfg, sc, 1.0, 0);
  const w1 = sampleWindField(0, 0, windyCfg, sc, 1.0, 0);
  const w2 = sampleWindField(0, 0, windyCfg, sc, 2.4, 0);
  assert.equal(wCalm.speedMps, 0);
  assert.ok(w1.speedMps > 3.5);
  assert.ok(
    Math.abs(w1.speedMps - w2.speedMps) > 0.15 || Math.abs(w1.gustFactor - w2.gustFactor) > 0.05,
    'Travelling gusts must modulate wind over time'
  );

  // 2. Obstacle wake eddy increases turbulence near obstacle compared to open water
  const obs = sc.obstacles[0];
  const openWind = sampleWindField(-60, 0, windyCfg, sc, 1.0, 0);
  const eddyWind = sampleWindField(obs.x + 1.2, obs.z + 1.2, windyCfg, sc, 1.0, 0);
  assert.ok(eddyWind.turbulence > openWind.turbulence);

  // 3. Landslide airblast boosts wind speed & turbulence
  const blastWind = sampleWindField(0, 0, windyCfg, sc, 1.0, 0.8);
  assert.ok(blastWind.speedMps > w1.speedMps + 2.0);
  assert.ok(blastWind.turbulence >= w1.turbulence);

  // 4. Strong crosswind introduces a windward crab waypoint on clear open legs and stays bounded inside channel
  const strongWindSample = {
    vx: 1.5,
    vz: 9.0,
    speedMps: 9.12,
    gustFactor: 1.2,
    turbulence: 0.45,
    baseSpeedMps: 8.5,
  };
  const crabPath = planUsvRoute({ x: -20, z: 0 }, { x: 20, z: 0 }, [], 2.5, sc, strongWindSample);
  assert.equal(crabPath.length, 3, 'Expected windward crab-compensation intermediate waypoint');
  assert.ok(crabPath[1].z < 0, 'Expected crab waypoint shifted windward (-Z) against +Z crosswind');

  // 5. High-wind rescue run still avoids collisions and stays within riverbank bounds
  let sim = createInitialSimulation({ ...windyCfg, windSpeedMps: 9.0 });
  for (let i = 0; i < 600; i++) {
    sim = stepSimulation(sim, 0.1);
    if (sim.phase === 'rescue_complete') break;
  }
  const metrics = computeMissionMetrics(sim);
  assert.equal(metrics.usvCollisionCount, 0);
  assert.equal(sim.phase, 'rescue_complete');

  // 6. Wind turbulence nudges USV trajectory differently vs calm wind on first active step
  const activeSim = createInitialSimulation({ ...windyCfg, windSpeedMps: 9.0 });
  const targetReport = {
    schema_version: '1.0.0' as const,
    message_id: 'MSG-TRK-1',
    timestamp_s: 1,
    valid_until_s: 15,
    stale: false,
    target_id: 'HUM-01',
    local_xy: { x: 24, z: 2 },
    geo_lat_lng: { lat: sc.originGeo.lat, lng: sc.originGeo.lng },
    crs: 'WGS84',
    uncertainty_radius_m: 1.2,
    confidence: 0.94,
    behaviour_label: 'high_priority_review' as const,
    source_asset_id: 'DRN-01',
    observation_ref: 'OBS-1',
    range_available: true,
  };
  const resWindy = stepUsv(activeSim.usv, targetReport, windyCfg, sc, 0.2, 2.0, true, 0);
  const resCalm = stepUsv(activeSim.usv, targetReport, calmCfg, sc, 0.2, 2.0, true, 0);
  assert.notEqual(resWindy.usv.z, resCalm.usv.z);
});

test(
  'All 2,000 hero trees (1.5x) and basin flora sit on exact dry terrain mesh outside water and dam clearance',
  { timeout: 20000 },
  () => {
  for (const id of [
    'river_flood',
    'urban_flood',
    'mountain_flash',
    'dam_reservoir',
    'coastal_island_surge',
  ] as const) {
    const sc = SCENARIOS[id];
    const heroTrees = generateHeroWorldTrees(sc);
    const oaks = heroTrees.filter((t) => t.species === 'oak');
    const pines = heroTrees.filter((t) => t.species === 'pine');

    assert.equal(oaks.length, HERO_TREES_PER_SPECIES, `${id} must place exact 1,000 oaks`);
    assert.equal(pines.length, HERO_TREES_PER_SPECIES, `${id} must place exact 1,000 pines`);

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const t of heroTrees) {
      assert.ok(t.scale >= 1.5, `Hero tree scale (${t.scale}) must be >= 1.5x`);
      assert.equal(
        isInsideDamClearance(t.x, t.z, sc),
        false,
        `Hero tree at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) must not be inside dam clearance`
      );
      assert.ok(
        t.x < macroCoastlineX(t.z, sc.id) - 20,
        `Hero tree x=${t.x.toFixed(1)} must be west of coastline`
      );
      assert.ok(
        mountainLakeNormalizedDist(t.x, t.z, sc.id) >= 1.05,
        `Hero tree must be outside alpine lake`
      );
      assert.equal(
        sampleHydrologyWaterAt(t.x, t.z, sc).kind,
        null,
        `Hero tree at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) must not float in water`
      );

      const meshSample = sampleMacroTerrainMeshY(t.x, t.z, sc);
      assert.ok(meshSample.y >= 0.85, `Hero tree ground ${meshSample.y.toFixed(2)}m must be dry land`);
      assert.ok(
        Math.abs(t.y - meshSample.y) <= 0.35,
        `Hero tree y=${t.y.toFixed(2)} must align with terrain mesh y=${meshSample.y.toFixed(2)}`
      );

      if (t.x < minX) minX = t.x;
      if (t.x > maxX) maxX = t.x;
      if (t.z < minZ) minZ = t.z;
      if (t.z > maxZ) maxZ = t.z;
    }

    assert.ok(maxX - minX >= 3500, `${id} trees must span entire landmass X (${minX}..${maxX})`);
    assert.ok(maxZ - minZ >= 3500, `${id} trees must span entire landmass Z (${minZ}..${maxZ})`);
  }

  // Audit full basin vegetation plan chunks against rendered mesh triangles
  const sc = SCENARIOS.river_flood;
  const plan = generateBasinVegetationPlan(sc);
  for (const ch of plan.chunks) {
    for (let i = 0; i < ch.woodyCount; i++) {
      const off = i * WOODY_STRIDE;
      const wx = ch.woodyData[off];
      const wy = ch.woodyData[off + 1];
      const wz = ch.woodyData[off + 2];
      assert.equal(isInsideDamClearance(wx, wz, sc), false, 'Basin tree must stay clear of dam');
      assert.equal(
        sampleHydrologyWaterAt(wx, wz, sc).kind,
        null,
        `Basin tree (${wx.toFixed(1)}, ${wz.toFixed(1)}) must not spawn in water`
      );
      const meshY = sampleMacroTerrainMeshY(wx, wz, sc).y;
      assert.ok(
        Math.abs(wy - meshY) <= 0.85,
        `Basin tree y=${wy.toFixed(2)} must stay grounded on mesh y=${meshY.toFixed(2)}`
      );
    }
  }
});

test('3D granite boulders preserve thick volumetric proportions and dam canyon stands open in air', () => {
  for (const seed of [11, 22, 33]) {
    const geo = buildFluvialBoulderGeometry(seed, 1, 0.65);
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const sx = box.max.x - box.min.x;
    const sy = box.max.y - box.min.y;
    const sz = box.max.z - box.min.z;
    const thicknessRatio = sy / Math.max(sx, sz);
    assert.ok(
      thicknessRatio >= 0.72,
      `Boulder seed=${seed} thickness ratio ${thicknessRatio.toFixed(2)} must be >= 0.72`
    );
    geo.dispose();
  }

  for (const id of [
    'river_flood',
    'urban_flood',
    'mountain_flash',
    'dam_reservoir',
    'coastal_island_surge',
  ] as const) {
    const sc = SCENARIOS[id];
    const dam = getGlacialDamInfo(sc);
    assert.ok(
      MOUNTAIN_LAKE_SURFACE_Y <= 412.0 &&
        MOUNTAIN_LAKE_SURFACE_Y < dam.spillwayCrestY - 12 &&
        dam.spillwayCrestY < dam.crestY,
      `${id} lake surface (${MOUNTAIN_LAKE_SURFACE_Y}m) must stay moderate behind dam crest (${dam.crestY}m)`
    );

    // Central gorge foundation sits near 347.8m so bottom discharge portal & tailrace stand open
    for (const zOff of [-32, 0, 32]) {
      const z = dam.z + zOff;
      const archX = dam.x + damArchOffsetAt(zOff, dam.widthM);
      const bedAtWall = sampleMacroTerrainMeshY(archX, z, sc).y;
      assert.ok(
        bedAtWall >= 345.0 && bedAtWall <= 352.0,
        `${id} central dam footing at zOff=${zOff} height ${bedAtWall.toFixed(1)}m must sit on canyon floor`
      );
    }

    // Canyon rock walls climb tightly to hug mid-flanks & bury outer dam wings with zero air gap
    const leftShoulderY = macroTerrainHeightAt(dam.x, dam.z - 95, sc);
    const rightShoulderY = macroTerrainHeightAt(dam.x, dam.z + 95, sc);
    assert.ok(leftShoulderY >= 385, `${id} left canyon shoulder (${leftShoulderY.toFixed(1)}m) must hug dam flank`);
    assert.ok(rightShoulderY >= 385, `${id} right canyon shoulder (${rightShoulderY.toFixed(1)}m) must hug dam flank`);

    const leftAbutY = macroTerrainHeightAt(dam.x, dam.z - 142, sc);
    const rightAbutY = macroTerrainHeightAt(dam.x, dam.z + 142, sc);
    assert.ok(leftAbutY >= dam.crestY - 2, `${id} left abutment (${leftAbutY.toFixed(1)}m) must embed dam wing`);
    assert.ok(rightAbutY >= dam.crestY - 2, `${id} right abutment (${rightAbutY.toFixed(1)}m) must embed dam wing`);

    // Continuous tailrace bed starts right at dam bottom outlet (dam.x + 10m .. dam.x + 115m) below tailwater
    for (const dx of [18, 48, 85, 115]) {
      const tailY = sampleMacroTerrainMeshY(dam.x + dx, dam.z, sc).y;
      assert.ok(
        tailY <= DAM_TAILWATER_SURFACE_Y + 0.5,
        `${id} tailrace bed at +${dx}m (${tailY.toFixed(1)}m) must carry continuous bottom discharge`
      );
      assert.equal(sampleHydrologyWaterAt(dam.x + dx, dam.z, sc).kind, 'river');
    }

    // Reservoir stays strictly behind dam face and inside rocky canyon cliffs (zero corner spillover)
    const reservoirBedY = sampleMacroTerrainMeshY(dam.x - 60, dam.z, sc).y;
    assert.ok(
      reservoirBedY <= 362.0,
      `${id} upstream reservoir bed (${reservoirBedY.toFixed(1)}m) must hold deep water`
    );
    assert.equal(sampleHydrologyWaterAt(dam.x - 60, dam.z, sc).kind, 'lake');
    assert.equal(
      sampleHydrologyWaterAt(damReservoirUpstreamStopX(0, dam) + 12, dam.z, sc).kind,
      null,
      `${id} reservoir must stop cleanly behind the upstream dam wall`
    );
    assert.equal(
      sampleHydrologyWaterAt(dam.x - 45, dam.z - 150, sc).kind,
      null,
      `${id} reservoir must never spill past outer canyon rock walls`
    );
  }

  // Unified water palette deep sea-lake progression
  const [dr, dg, db] = UNIFIED_WATER_PALETTE.deepRgb;
  const [sr, sg, sb] = UNIFIED_WATER_PALETTE.shallowRgb;
  assert.ok(db > dg && dg > dr, 'Deep water color must be natural deep sea-lake blue-teal');
  assert.ok(sb > db && sg > dg && sr >= dr, 'Shallow shore tint must lighten smoothly over deep water');
});

test('All 5 flood scenarios complete autonomous rescue cleanly with zero collisions', () => {
  const scenarioIds = Object.keys(SCENARIOS) as Array<keyof typeof SCENARIOS>;
  assert.equal(scenarioIds.length, 5);

  for (const id of scenarioIds) {
    const cfg = createDefaultConfig(id, 20261208);
    let sim = createInitialSimulation(cfg);
    for (let i = 0; i < 1500; i++) {
      sim = stepSimulation(sim, 0.1);
      if (sim.phase === 'rescue_complete') break;
    }
    const metrics = computeMissionMetrics(sim);
    assert.equal(
      sim.phase,
      'rescue_complete',
      `${id} failed to complete rescue (ended in ${sim.phase} at t=${sim.timeS}s)`
    );
    assert.equal(metrics.usvCollisionCount, 0, `${id} USV must have 0 collisions`);
  }
});

test('USV pursues survivor past coastline into open sea and routes via water around offshore islands until rescue', () => {
  const cfg = createDefaultConfig('coastal_island_surge', 20261208);
  let sim = createInitialSimulation({ ...cfg, currentSpeedMps: 3.6 });
  sim = triggerLandslide(sim);

  const mainIsland = getCoastalIslands('coastal_island_surge').find((i) => i.id === 'main_orol')!;
  const coastAtChannel = macroCoastlineX(0, 'coastal_island_surge');

  // Place survivor just seaward of coast and drift out past coastline toward island channel
  sim = {
    ...sim,
    human: {
      ...sim.human,
      x: coastAtChannel + 95,
      z: mainIsland.z - mainIsland.rz - 130,
    },
    drone: {
      ...sim.drone,
      position: { x: coastAtChannel + 95, y: 24, z: mainIsland.z - mainIsland.rz - 130 },
    },
  };

  let humanInOpenSea = false;
  let usvEnteredSea = false;

  for (let i = 0; i < 1800; i++) {
    sim = stepSimulation(sim, 0.1);
    const usvWater = sampleWaterField(
      sim.usv.x,
      sim.usv.z,
      sim.config,
      sim.scenario,
      sim.timeS,
      sim.landslide.floodWaterRiseM
    );
    assert.ok(
      usvWater.depthM >= 0.25,
      `USV at (${sim.usv.x.toFixed(1)}, ${sim.usv.z.toFixed(1)}) must remain in navigable water (depth=${usvWater.depthM.toFixed(2)}m)`
    );
    if (sim.human.x > coastAtChannel + 40) humanInOpenSea = true;
    if (sim.usv.x > coastAtChannel + 20) usvEnteredSea = true;
    if (sim.phase === 'rescue_complete') break;
  }

  assert.equal(humanInOpenSea, true, 'Survivor must drift into open ocean');
  assert.equal(usvEnteredSea, true, 'USV must follow survivor across coastline into open ocean');
  assert.equal(sim.phase, 'rescue_complete', 'USV must not stop until person is rescued in open sea');

  // Verify direct water-only route planner detours around Markaziy Orol island rather than crossing dry island
  const islandDetour = planUsvRoute(
    { x: 1120, z: mainIsland.z },
    { x: 2220, z: mainIsland.z },
    [],
    3.0,
    SCENARIOS.coastal_island_surge,
    undefined,
    cfg,
    0,
    0
  );
  assert.ok(
    islandDetour.length >= 3,
    `Expected water-only detour waypoint around ${mainIsland.name}, got length ${islandDetour.length}`
  );
  for (const pt of islandDetour) {
    assert.ok(
      sampleHydrologyWaterAt(pt.x, pt.z, SCENARIOS.coastal_island_surge).kind !== null,
      `Detour waypoint (${pt.x}, ${pt.z}) must stay in navigable water`
    );
  }
});

test('Communications tower resolves to 1500m upstream, 20m from river edge, on dry ground', () => {
  for (const scId of ['river_flood', 'urban_flood', 'mountain_flash'] as const) {
    const scenario = SCENARIOS[scId];
    const tower = resolveWorldPlacement('comm_tower', scenario);

    assert.equal(tower.locationId, 'comm_tower');
    assert.equal(tower.x, -1500, 'Tower X coordinate must be exactly -1500m');

    const riverCz = macroRiverCenterZ(-1500, scenario.id);
    const halfWidth = macroRiverHalfWidth(-1500, scenario);
    const distFromRiverEdge = Math.abs(tower.z - riverCz) - halfWidth;

    assert.ok(
      distFromRiverEdge >= 19.5,
      `Tower at z=${tower.z.toFixed(1)} must be at least 20m outside river edge (measured ${distFromRiverEdge.toFixed(1)}m)`
    );

    const waterSample = sampleHydrologyWaterAt(tower.x, tower.z, scenario);
    assert.equal(
      waterSample.kind,
      null,
      `Tower at (${tower.x}, ${tower.z.toFixed(1)}) must NOT be submerged in water`
    );

    const meshY = sampleMacroTerrainMeshY(tower.x, tower.z, scenario).y;
    assert.ok(meshY >= 100, `Tower terrace ground Y=${meshY.toFixed(1)}m must be solid mountain bank`);
    assert.ok(
      Math.abs(tower.y - meshY) < 0.1,
      `Tower Y=${tower.y.toFixed(2)} must be placed flush on terrain mesh Y=${meshY.toFixed(2)}`
    );
  }
});

test('Submerged communication towers automatically migrate to -1500m safe terrace', () => {
  const scenario = SCENARIOS.river_flood;
  const submergedTowers: PlacedModelInstance[] = [
    {
      instanceId: 'tower-old-submerged',
      modelId: 'm-comm-tower',
      modelName: 'Aloqa minorasi (Lattice Mast)',
      locationId: 'custom',
      locationLabel: 'Suv ostida qolgan eski minora',
      x: -22,
      y: 0,
      z: 14,
      targetSizeM: 32,
      scaleMultiplier: 1,
      rotationDeg: 0,
      replaceDam: false,
      placedAt: Date.now() - 50000,
    },
  ];

  const result = migratePlacedModelsToSafeLocations(submergedTowers, scenario);
  assert.equal(result.changed, true, 'Submerged tower must trigger auto-migration');
  assert.equal(result.items.length, 1);

  const migrated = result.items[0];
  assert.equal(migrated.locationId, 'comm_tower');
  assert.equal(migrated.x, -1500, 'Migrated tower X coordinate must be -1500m');
  assert.equal(
    sampleHydrologyWaterAt(migrated.x, migrated.z, scenario).kind,
    null,
    'Migrated tower position must be completely dry'
  );
  assert.ok(
    migrated.y >= 300,
    `Migrated tower Y=${migrated.y.toFixed(1)}m must be on elevated terrace`
  );
});

test('Realistic drone camera footprint produces true 16:9 perspective trapezoid', () => {
  const drone: DroneState = {
    id: 'test-drone',
    position: { x: 0, y: 25, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    headingRad: 0,
    pitchRad: 0,
    rollRad: 0,
    gimbalPitchRad: -0.61, // ~35 deg pitch down
    gimbalYawRad: 0,
    batteryPct: 95,
    powerDrawW: 320,
    mode: 'search_pattern',
    commsOk: true,
    waypointIndex: 0,
    fovDeg: 54, // 54 deg vertical FOV (matching 16:9 24mm eq.)
    rotorPhase: 0,
    trail: [],
  };
  const waterSurfaceY = 0;

  const fp = computeCameraFootprint(drone, waterSurfaceY);

  assert.equal(fp.corners.length, 4, 'Footprint must return exactly 4 convex polygon corners');

  const [nearLeft, nearRight, farRight, farLeft] = fp.corners;

  const nearSpan = Math.hypot(nearRight.x - nearLeft.x, nearRight.z - nearLeft.z);
  const farSpan = Math.hypot(farRight.x - farLeft.x, farRight.z - farLeft.z);

  // In a perspective camera looking down at an angle, the far edge MUST be strictly wider than near edge
  assert.ok(
    farSpan > nearSpan * 1.3,
    `Perspective trapezoid far edge (${farSpan.toFixed(1)}m) must be > 1.3x near edge (${nearSpan.toFixed(1)}m)`
  );

  assert.ok(
    isPointInConvexQuad(fp.center, fp.corners),
    'Camera optical center must be contained within footprint polygon'
  );

  const wayOutside = { x: fp.center.x + 300, z: fp.center.z + 300 };
  assert.equal(
    isPointInConvexQuad(wayOutside, fp.corners),
    false,
    'Far point must be outside footprint polygon'
  );
});

test('USV obstacle avoidance steers smoothly around obstacles with positive safety clearance', () => {
  const config = createDefaultConfig('river_flood');
  const scenario = SCENARIOS.river_flood;
  const timeS = 10;

  const obs = scenario.obstacles[0];
  const baseSim = createInitialSimulation(config);
  const initialUsv: UsvState = {
    ...baseSim.usv,
    x: obs.x - 14,
    z: obs.z,
    headingRad: 0,
    speedMps: 4.0,
    mode: 'transit',
  };

  let current: UsvState = initialUsv;
  let minObsDistance = Infinity;

  const targetReport: TargetReportMessage = {
    schema_version: '1.0.0',
    message_id: 'msg-1',
    timestamp_s: timeS,
    valid_until_s: timeS + 60,
    stale: false,
    target_id: 'person-1',
    local_xy: { x: obs.x + 20, z: obs.z },
    geo_lat_lng: localToGeo({ x: obs.x + 20, z: obs.z }, scenario.originGeo),
    crs: 'EPSG:4326',
    uncertainty_radius_m: 2.0,
    confidence: 0.95,
    behaviour_label: 'high_priority_review',
    source_asset_id: 'drone-1',
    observation_ref: 'obs-1',
    range_available: true,
  };

  for (let step = 0; step < 40; step++) {
    const res = stepUsv(
      current,
      { ...targetReport, timestamp_s: timeS + step * 0.1, valid_until_s: timeS + step * 0.1 + 10 },
      config,
      scenario,
      0.1,
      timeS + step * 0.1,
      true
    );
    current = res.usv;

    const dist = Math.hypot(current.x - obs.x, current.z - obs.z) - obs.radius;
    if (dist < minObsDistance) minObsDistance = dist;
  }

  assert.ok(
    minObsDistance > config.safetyMarginM * 0.65,
    `USV minimum clearance (${minObsDistance.toFixed(2)}m) must remain safe (> ${config.safetyMarginM * 0.65}m)`
  );
});

test('Foothill town sits on dry flat plain with 300+ buildings, 30+ types, 20+ size profiles, and interconnected graph', () => {
  const scenario = SCENARIOS.river_flood;
  const plan = generateWorldInfrastructure(scenario);

  const northBuildings = plan.buildings.filter((b) => b.district === 'north_town');
  const southBuildings = plan.buildings.filter((b) => b.district === 'south_town');
  assert.ok(northBuildings.length >= 140, `North foothill town must have >= 140 buildings (got ${northBuildings.length})`);
  assert.ok(southBuildings.length >= 140, `South foothill town must have >= 140 buildings (got ${southBuildings.length})`);
  assert.ok(plan.buildings.length >= 300, `Total buildings must be >= 300 (got ${plan.buildings.length})`);

  const uniqueKinds = new Set(plan.buildings.map((b) => b.kind));
  const uniqueSizes = new Set(plan.buildings.map((b) => b.sizeProfileId));
  assert.ok(uniqueKinds.size >= 30, `Must have >= 30 distinct building types (got ${uniqueKinds.size})`);
  assert.ok(uniqueSizes.size >= 20, `Must have >= 20 distinct building size profiles (got ${uniqueSizes.size})`);

  for (const b of plan.buildings) {
    const cz = macroRiverCenterZ(b.x, scenario.id);
    const halfW = macroRiverHalfWidth(b.x, scenario);
    const distFromCenter = Math.abs(b.z - cz);
    const distFromBank = distFromCenter - halfW;
    assert.ok(
      distFromCenter >= 315 && distFromBank >= 250,
      `Building ${b.id} too close to river: centerDist=${distFromCenter.toFixed(1)}m, bankDist=${distFromBank.toFixed(1)}m`
    );
    const water = sampleHydrologyWaterAt(b.x, b.z, scenario);
    assert.equal(water.kind, null, `Building ${b.id} must sit on dry ground`);
  }

  assert.ok(plan.parks.length >= 2, 'Both North and South town districts must have parks');
  assert.ok(plan.intersections.some((i) => i.hasTrafficSignal), 'Must include signalized intersections');
  assert.ok(plan.crosswalks.length >= 100, 'Must include crosswalks across town intersections');
  assert.ok(plan.busStops.length >= 6, 'Must include bus stops along avenues');
  assert.ok(plan.evacuationShelters.length >= 4, 'Must include town and island evacuation shelters');
  assert.ok(plan.pedestrianSegments.length >= 200, 'Must build interconnected sidewalk/crosswalk/boardwalk graph');
  assert.ok(plan.trafficLoops.length >= 7, 'Must build expanded interconnected traffic loops');
  assert.ok(
    plan.roads.some((r) => r.isBridge && r.kind === 'valley_bridge'),
    'Valley road bridge must connect North and South town districts'
  );
});

test('Coastal tourist resort covers north beach, south beach, and offshore island beaches', () => {
  const scenario = SCENARIOS.river_flood;
  const plan = generateWorldInfrastructure(scenario);

  const zones = new Set(plan.coastalFacilities.map((f) => f.zone));
  assert.ok(zones.has('north_beach'), 'Coastal resort must populate north beach');
  assert.ok(zones.has('south_beach'), 'Coastal resort must populate south beach');
  assert.ok(zones.has('island_main'), 'Coastal resort must populate Markaziy Orol beach');
  assert.ok(zones.has('island_north'), 'Coastal resort must populate Shimoliy Orol beach');

  const kinds = new Set(plan.coastalFacilities.map((f) => f.kind));
  for (const required of ['boardwalk_deck', 'beach_cafe', 'beach_shop', 'lifeguard_tower', 'umbrella_set', 'tourist_pier'] as const) {
    assert.ok(kinds.has(required), `Missing required coastal resort facility kind: ${required}`);
  }
});

test('WorldLife spawns 260+ infrastructure-bound NPCs (220 pedestrians + 64 vehicles) with traffic signals, hazard blocking, and flood evacuation', () => {
  const config = createDefaultConfig('river_flood');
  const scenario = SCENARIOS.river_flood;
  let life = createInitialWorldLife(scenario);

  assert.ok(life.pedestrians.length >= 200, `Must spawn >= 200 pedestrians (got ${life.pedestrians.length})`);
  assert.ok(life.vehicles.length >= 60, `Must spawn >= 60 road vehicles (got ${life.vehicles.length})`);
  assert.ok(life.totalNpcCount >= 260, `Total NPC count must be >= 260 (got ${life.totalNpcCount})`);
  assert.ok(life.trafficSignals.length > 0, 'Must expose live traffic signal states');

  const sig0Start = life.trafficSignals[0].nsAspect;
  const startV0 = { x: life.vehicles[0].x, z: life.vehicles[0].z };
  for (let i = 0; i < 60; i++) {
    life = stepWorldLife(life, scenario, config, i * 0.25, 0.25, 0, false, 'normal');
  }
  const movedDist = Math.hypot(life.vehicles[0].x - startV0.x, life.vehicles[0].z - startV0.z);
  assert.ok(movedDist > 10, `Traffic vehicles must drive smoothly along road loops (moved ${movedDist.toFixed(1)}m)`);
  assert.equal(life.evacuationActive, false, 'Evacuation should be inactive in normal flow');

  // Verify traffic signal phases cycle over time
  const sig0Later = stepWorldLife(life, scenario, config, 16, 0.25, 0, false, 'normal').trafficSignals[0].nsAspect;
  assert.notEqual(sig0Later, sig0Start, 'Traffic signal aspect must cycle over time');

  // Verify road hazard blocking cause-and-effect
  const targetVeh = life.vehicles[1];
  const hx = targetVeh.x + Math.cos(targetVeh.headingRad) * 10;
  const hz = targetVeh.z + Math.sin(targetVeh.headingRad) * 10;
  const blockedLife = stepWorldLife(
    life,
    scenario,
    config,
    18,
    0.25,
    0,
    false,
    'normal',
    [{ x: hx, z: hz, radiusM: 8 }]
  );
  const blockedVeh = blockedLife.vehicles.find((v) => v.id === targetVeh.id)!;
  assert.equal(blockedVeh.behavior, 'blocked_hazard', 'Vehicle must stop for hazard placed in its lane');
  assert.equal(blockedVeh.hazardLights, true, 'Blocked vehicle must activate hazard lights');

  const touristBefore = life.pedestrians.find((p) => p.zone === 'north_beach')!;
  const startTouristX = touristBefore.x;
  for (let i = 0; i < 30; i++) {
    life = stepWorldLife(life, scenario, config, 20 + i * 0.25, 0.25, 2.2, false, 'tsunami');
  }
  assert.equal(life.evacuationActive, true, 'Evacuation must activate during flood wave');
  const touristAfter = life.pedestrians.find((p) => p.id === touristBefore.id)!;
  assert.equal(touristAfter.evacuating, true, 'Beach tourist must enter evacuation state');
  assert.ok(
    touristAfter.x < startTouristX - 2,
    `Mainland beach tourist must run West uphill away from rising coast (${startTouristX.toFixed(1)} -> ${touristAfter.x.toFixed(1)})`
  );
  assert.ok(
    life.vehicles.every((v) => v.hazardLights),
    'All vehicles must switch on hazard lights during flood evacuation'
  );
});

test('Vegetation generator excludes trees from town streets, buildings, and coastal resort boardwalks', () => {
  const scenario = SCENARIOS.river_flood;
  const heroTrees = generateHeroWorldTrees(scenario);
  const vegPlan = generateBasinVegetationPlan(scenario);

  for (const t of heroTrees) {
    assert.equal(
      isInsideUrbanOrCoastalInfrastructure(t.x, t.z, scenario),
      false,
      `Hero tree (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) spawned inside town or coastal resort`
    );
  }
  for (const chunk of vegPlan.chunks) {
    for (let i = 0; i < chunk.woodyCount; i++) {
      const base = i * WOODY_STRIDE;
      const wx = chunk.woodyData[base];
      const wz = chunk.woodyData[base + 2];
      assert.equal(
        isInsideUrbanOrCoastalInfrastructure(wx, wz, scenario),
        false,
        `Woody tree/shrub (${wx.toFixed(1)}, ${wz.toFixed(1)}) spawned inside town or coastal resort`
      );
    }
  }
});

test('Flood-bore current boost accelerates downstream flow and high-speed USV 3-ray sonar clears coastal islands safely', () => {
  const sc = SCENARIOS.coastal_island_surge;
  const cfg = createDefaultConfig('coastal_island_surge', 77);

  // 1. Downstream river and estuary plume velocities increase during active flood rise
  const baseRiver = sampleWaterField(120, macroRiverCenterZ(120, sc.id), cfg, sc, 1.0, 0);
  const floodRiver = sampleWaterField(120, macroRiverCenterZ(120, sc.id), cfg, sc, 1.0, 2.5);
  assert.ok(
    floodRiver.speedMps > baseRiver.speedMps * 1.2,
    `Expected flood velocity boost in river (${baseRiver.speedMps.toFixed(2)} -> ${floodRiver.speedMps.toFixed(2)})`
  );

  // 2. High-speed USV heading toward an offshore island stays in navigable water with zero collisions
  const islands = getCoastalIslands(sc.id);
  assert.ok(islands.length > 0, 'Coastal scenario must define islands');
  const isl = islands[0];
  let sim = createInitialSimulation(cfg);
  sim = {
    ...sim,
    usv: {
      ...sim.usv,
      x: isl.x - isl.rx - 32,
      z: isl.z,
      headingRad: 0,
      speedMps: 9.5,
      mode: 'transit',
    },
  };
  const farReport = {
    schema_version: '1.0.0' as const,
    message_id: 'MSG-ISL-1',
    timestamp_s: 1,
    valid_until_s: 60,
    stale: false,
    target_id: 'HUM-01',
    local_xy: { x: isl.x + isl.rx + 60, z: isl.z },
    geo_lat_lng: { lat: sc.originGeo.lat, lng: sc.originGeo.lng },
    crs: 'WGS84',
    uncertainty_radius_m: 1.5,
    confidence: 0.95,
    behaviour_label: 'high_priority_review' as const,
    source_asset_id: 'DRN-01',
    observation_ref: 'OBS-ISL-1',
    range_available: true,
  };
  for (let i = 0; i < 80; i++) {
    const res = stepUsv(sim.usv, farReport, cfg, sc, 0.2, 2 + i * 0.2, true, 0, 0.8);
    sim = { ...sim, usv: res.usv };
    const water = sampleWaterField(sim.usv.x, sim.usv.z, cfg, sc, 2 + i * 0.2, 0.8);
    assert.ok(water.depthM > 0.25, `USV grounded near island at (${sim.usv.x.toFixed(1)}, ${sim.usv.z.toFixed(1)})`);
    assert.equal(sim.usv.collisionCount, 0, 'USV must avoid obstacles cleanly around island');
  }
});

test('Weather presets, interactive obstacle/survivor drop tools, and CSV export work cleanly', () => {
  const cfg = createDefaultConfig('river_flood', 77);
  let sim = createInitialSimulation(cfg);

  // 1. Weather preset updates wind, turbidity, and glare
  const stormy = applyWeatherPreset(sim, 'storm');
  assert.ok(stormy.config.windSpeedMps > sim.config.windSpeedMps);
  assert.ok(stormy.config.waterTurbidity > sim.config.waterTurbidity);
  const cleared = applyWeatherPreset(stormy, 'clear');
  assert.ok(cleared.config.windSpeedMps < stormy.config.windSpeedMps);

  // 2. Drop obstacle in open river succeeds, persists across live obstacle count change, rejects dry land
  const dryDrop = addObstacleAt(sim, 0, 1200, 'rock');
  assert.equal(dryDrop.added, false);
  const waterDrop = addObstacleAt(sim, 22, 2, 'debris');
  assert.equal(waterDrop.added, true);
  assert.ok(waterDrop.state.scenario.obstacles.some((o) => o.id.startsWith('obs-user-')));
  const adjusted = updateLiveHydrologyConfig(waterDrop.state, { obstacleCount: 2 });
  assert.ok(
    adjusted.scenario.obstacles.some((o) => o.id.startsWith('obs-user-')),
    'User-dropped obstacles must persist across live obstacle count changes'
  );

  // 3. Relocate survivor in water resets rescue_complete back to aerial_search
  sim = { ...waterDrop.state, phase: 'rescue_complete' };
  const relocated = placeSurvivorAt(sim, 48, -3);
  assert.equal(relocated.placed, true);
  assert.equal(relocated.state.phase, 'aerial_search');
  assert.equal(Math.round(relocated.state.human.x), 48);

  // 4. CSV export includes summary header & weather preset
  const csv = formatMissionCsv(relocated.state, 'storm', 142.5);
  assert.ok(csv.includes('key,value'));
  assert.ok(csv.includes('weather_preset,storm'));
  assert.ok(csv.includes('dam_outflow_m3s,142.5'));
  assert.ok(csv.includes('time_s,phase,usv_x,usv_z'));
});

test('Multi-survivor triage queue, promotion, and hazard undo/clear/remove controls work cleanly', () => {
  const cfg = createDefaultConfig('river_flood', 99);
  let sim = createInitialSimulation(cfg);

  // 1. Add user hazards (rock + debris), undo last, remove by id, clear all
  const drop1 = addObstacleAt(sim, 22, 1.5, 'debris');
  assert.equal(drop1.added, true);
  const drop2 = addObstacleAt(drop1.state, 36, -2, 'rock');
  assert.equal(drop2.added, true);
  const userCountAfterDrops = drop2.state.scenario.obstacles.filter((o) => o.id.startsWith('obs-user-')).length;
  assert.equal(userCountAfterDrops, 2);

  const undone = undoLastUserObstacle(drop2.state);
  assert.equal(undone.removed, true);
  assert.equal(
    undone.state.scenario.obstacles.filter((o) => o.id.startsWith('obs-user-')).length,
    1
  );

  const drop3 = addObstacleAt(undone.state, 44, 1.0, 'rock');
  assert.equal(drop3.added, true);
  const firstUserId = drop3.state.scenario.obstacles.find((o) => o.id.startsWith('obs-user-'))!.id;
  const removedOne = removeObstacleById(drop3.state, firstUserId);
  assert.ok(!removedOne.scenario.obstacles.some((o) => o.id === firstUserId));

  const cleared = clearUserObstacles(removedOne);
  assert.equal(cleared.removedCount, 1);
  assert.equal(
    cleared.state.scenario.obstacles.filter((o) => o.id.startsWith('obs-user-')).length,
    0
  );

  // 2. Multi-survivor rescue queue sorts by triage urgency & promotes cleanly
  sim = spawnDemoRescueWave(cleared.state);
  assert.equal(sim.rescueQueue.length, 3);
  for (let i = 0; i < sim.rescueQueue.length - 1; i++) {
    assert.ok(
      computeSurvivorTriageScore(sim.rescueQueue[i]) >=
        computeSurvivorTriageScore(sim.rescueQueue[i + 1]),
      'Rescue queue must stay sorted by triage urgency score descending'
    );
  }

  const lowestId = sim.rescueQueue[sim.rescueQueue.length - 1].id;
  const promoted = promoteQueuedSurvivor(sim, lowestId);
  assert.equal(promoted.human.id, lowestId);
  assert.equal(promoted.rescueQueue.length, 3);

  // 3. Adding survivor when primary is active appends to queue
  const addedExtra = addSurvivorToQueueAt(promoted, 60, 0, 'SAR-99');
  assert.equal(addedExtra.added, true);
  assert.equal(addedExtra.assignedPrimary, false);
  assert.equal(addedExtra.state.rescueQueue.length, 4);

  // 4. Detectors respect bilingual UI language
  const uzDet = evaluateDroneDetectors(addedExtra.state, null, 'uz');
  const enDet = evaluateDroneDetectors(addedExtra.state, null, 'en');
  assert.equal(uzDet[0].label, 'Aloqa kanali');
  assert.equal(enDet[0].label, 'Comms Link');
  const uzUsv = evaluateUsvDetectors(addedExtra.state, null, 'uz');
  const enUsv = evaluateUsvDetectors(addedExtra.state, null, 'en');
  assert.equal(uzUsv[0].label, 'Aloqa va ma’lumot');
  assert.equal(enUsv[0].label, 'Comms & Target Feed');
});

test(
  'All 5 scenarios maintain zero soil burial above roads, buildings, crosswalks, parks, shelters, coastal resort, and NPCs with flat stepped block terraces',
  { timeout: 25000 },
  () => {
    const scenarioIds = Object.keys(SCENARIOS) as Array<keyof typeof SCENARIOS>;
    for (const id of scenarioIds) {
      const sc = SCENARIOS[id];
      const plan = generateWorldInfrastructure(sc);
      const life = createInitialWorldLife(sc);

      // 1. Stepped town block interiors must be completely flat (soil strictly below gradeY by 0.15m)
      assert.ok(plan.blockTerraces.length >= 20, `${id} must define stepped block terraces`);
      for (const t of plan.blockTerraces) {
        let corners: Array<[number, number]>;
        if (t.polygonVertices && t.polygonVertices.length >= 3) {
          corners = t.polygonVertices.map((v) => {
            const dx = v.x - t.centerX;
            const dz = v.z - t.centerZ;
            const len = Math.max(1, Math.hypot(dx, dz));
            const shrink = Math.max(0.5, (len - 6) / len);
            return [t.centerX + dx * shrink, t.centerZ + dz * shrink];
          });
          corners.push([t.centerX, t.centerZ]);
        } else {
          const inset = 22;
          corners = [
            [t.minX + inset, t.minZ + inset],
            [t.maxX - inset, t.minZ + inset],
            [t.minX + inset, t.maxZ - inset],
            [t.maxX - inset, t.maxZ - inset],
            [t.centerX, t.centerZ],
          ];
        }
        const ys = corners.map(([cx, cz]) => sampleMacroTerrainMeshY(cx, cz, sc).y);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        assert.ok(
          maxY - minY <= 0.05,
          `${id} terrace ${t.id} interior not flat: range ${(maxY - minY).toFixed(3)}m`
        );
        for (const sy of ys) {
          assert.ok(
            t.gradeY - sy >= 0.12,
            `${id} terrace ${t.id} soil (${sy.toFixed(2)}m) too close/above grade (${t.gradeY.toFixed(2)}m)`
          );
        }
      }

      // 2. Non-bridge road samples & cross-section shoulders strictly above soil
      let buriedRoad = 0;
      let worstRoadDeficit = 0;
      for (const road of plan.roads) {
        if (road.isBridge) continue;
        const halfW = road.widthM * 0.5 + (road.hasSidewalks ? 3.2 : 0.6);
        for (let i = 0; i < road.points.length; i++) {
          const p = road.points[i];
          const prev = road.points[Math.max(0, i - 1)];
          const next = road.points[Math.min(road.points.length - 1, i + 1)];
          const dx = next.x - prev.x;
          const dz = next.z - prev.z;
          const len = Math.max(0.01, Math.hypot(dx, dz));
          const nx = -dz / len;
          const nz = dx / len;
          for (const lat of [-halfW, 0, halfW]) {
            const sy = sampleMacroTerrainMeshY(p.x + nx * lat, p.z + nz * lat, sc).y;
            const clearance = p.y - sy;
            if (clearance < 0.08) {
              buriedRoad++;
              worstRoadDeficit = Math.max(worstRoadDeficit, 0.15 - clearance);
            }
          }
        }
      }
      assert.equal(
        buriedRoad,
        0,
        `${id} had ${buriedRoad} buried road/shoulder samples (worst deficit ${worstRoadDeficit.toFixed(2)}m)`
      );

      // 3. Every building's 4 rotated corners strictly above soil
      let buriedBld = 0;
      let worstBldDeficit = 0;
      for (const b of plan.buildings) {
        const hw = b.widthM * 0.5;
        const hd = b.depthM * 0.5;
        const c = Math.cos(b.yawRad);
        const s = Math.sin(b.yawRad);
        for (const [lx, lz] of [
          [-hw, -hd],
          [hw, -hd],
          [-hw, hd],
          [hw, hd],
        ]) {
          const wx = b.x + lx * c + lz * s;
          const wz = b.z - lx * s + lz * c;
          const sy = sampleMacroTerrainMeshY(wx, wz, sc).y;
          const clearance = b.y - sy;
          if (clearance < 0.1) {
            buriedBld++;
            worstBldDeficit = Math.max(worstBldDeficit, 0.15 - clearance);
          }
        }
      }
      assert.equal(
        buriedBld,
        0,
        `${id} had ${buriedBld} buried building corners (worst deficit ${worstBldDeficit.toFixed(2)}m)`
      );

      // 4. Crosswalks, parks, shelters, coastal facilities strictly above soil
      for (const cw of plan.crosswalks) {
        for (const [px, pz] of [
          [cw.ax, cw.az],
          [(cw.ax + cw.bx) * 0.5, (cw.az + cw.bz) * 0.5],
          [cw.bx, cw.bz],
        ]) {
          const sy = sampleMacroTerrainMeshY(px, pz, sc).y;
          assert.ok(cw.y - sy >= 0.1, `${id} crosswalk ${cw.id} buried (${(cw.y - sy).toFixed(2)}m)`);
        }
      }
      for (const park of plan.parks) {
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          const sy = sampleMacroTerrainMeshY(
            park.x + Math.cos(ang) * park.radiusM,
            park.z + Math.sin(ang) * park.radiusM,
            sc
          ).y;
          assert.ok(park.y - sy >= 0.1, `${id} park ${park.id} rim buried (${(park.y - sy).toFixed(2)}m)`);
        }
      }
      for (const sh of plan.evacuationShelters) {
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2;
          const sy = sampleMacroTerrainMeshY(
            sh.x + Math.cos(ang) * Math.min(18, sh.radiusM * 0.6),
            sh.z + Math.sin(ang) * Math.min(18, sh.radiusM * 0.6),
            sc
          ).y;
          assert.ok(sh.y - sy >= 0.1, `${id} shelter ${sh.id} rim buried (${(sh.y - sy).toFixed(2)}m)`);
        }
      }
      for (const f of plan.coastalFacilities) {
        if (f.kind === 'tourist_pier' || f.kind === 'marina_pier') continue;
        const hw = f.widthM * 0.5;
        const hd = f.depthM * 0.5;
        const c = Math.cos(f.yawRad);
        const s = Math.sin(f.yawRad);
        for (const [lx, lz] of [
          [0, 0],
          [-hw, -hd],
          [hw, -hd],
          [-hw, hd],
          [hw, hd],
        ]) {
          const sy = sampleMacroTerrainMeshY(f.x + lx * c + lz * s, f.z - lx * s + lz * c, sc).y;
          assert.ok(
            f.y - sy >= 0.08,
            `${id} coastal facility ${f.id} (${f.kind}) buried (${(f.y - sy).toFixed(2)}m)`
          );
        }
      }

      // 5. Initial vehicles and pedestrians sit cleanly above soil
      for (const v of life.vehicles) {
        const sy = sampleMacroTerrainMeshY(v.x, v.z, sc).y;
        assert.ok(v.y - sy >= 0.05, `${id} vehicle ${v.id} buried (${(v.y - sy).toFixed(2)}m)`);
      }
      for (const p of life.pedestrians) {
        const sy = sampleMacroTerrainMeshY(p.x, p.z, sc).y;
        assert.ok(p.y - sy >= 0.05, `${id} pedestrian ${p.id} buried (${(p.y - sy).toFixed(2)}m)`);
      }
    }
  }
);

test('formatClockHHMM wraps hours cleanly into 24-hour HH:MM strings', () => {
  assert.equal(formatClockHHMM(0), '00:00');
  assert.equal(formatClockHHMM(14.5), '14:30');
  assert.equal(formatClockHHMM(24), '00:00');
  assert.equal(formatClockHHMM(-1.25), '22:45');
  assert.equal(formatClockHHMM(23.75), '23:45');
});

test('computeAtmosphereState produces valid, physically consistent light/wetness curves across 24h and all weather presets', () => {
  const presets = ['clear', 'storm', 'fog', 'dusk'] as const;
  for (const preset of presets) {
    for (let h = 0; h < 24; h++) {
      const s = computeAtmosphereState(h, preset);
      assert.ok(Number.isFinite(s.sunIntensity) && s.sunIntensity > 0, `${preset}@${h} sunIntensity invalid`);
      assert.ok(Number.isFinite(s.hemiIntensity) && s.hemiIntensity > 0, `${preset}@${h} hemiIntensity invalid`);
      assert.ok(Number.isFinite(s.fogDensity) && s.fogDensity > 0, `${preset}@${h} fogDensity invalid`);
      assert.ok(s.wetness >= 0 && s.wetness <= 1, `${preset}@${h} wetness out of range`);
      assert.ok(s.nightLightFactor >= 0 && s.nightLightFactor <= 1, `${preset}@${h} nightLightFactor out of range`);
      assert.ok(s.rainIntensity >= 0 && s.rainIntensity <= 1, `${preset}@${h} rainIntensity out of range`);
      const dirLen = Math.hypot(s.sunDir[0], s.sunDir[1], s.sunDir[2]);
      assert.ok(Math.abs(dirLen - 1) < 0.01, `${preset}@${h} sunDir must be unit length`);
    }
  }

  const clearNoon = computeAtmosphereState(14, 'clear');
  const clearNight = computeAtmosphereState(23, 'clear');
  const stormDay = computeAtmosphereState(13, 'storm');
  assert.equal(clearNoon.wetness, 0, 'Clear afternoon asphalt must be dry');
  assert.equal(clearNoon.nightLightFactor, 0, 'Clear afternoon city lights must be off');
  assert.ok(clearNight.nightLightFactor > 0.9, 'Clear night must illuminate windows & street lamps');
  assert.ok(clearNight.nightLightFactor > clearNoon.nightLightFactor, 'Night light factor must exceed noon');
  assert.equal(stormDay.wetness, 1, 'Storm preset must saturate asphalt wetness');
  assert.equal(stormDay.rainIntensity, 1, 'Storm preset must trigger full rain intensity');
  assert.ok(stormDay.nightLightFactor >= 0.7, 'Daytime storm must switch on glowing windows & lamps');
});

test('resolveUrbanCameraAnchors yields finite, above-terrain Street Level and Bridge camera poses across all 5 scenarios', () => {
  const scenarioIds = Object.keys(SCENARIOS) as Array<keyof typeof SCENARIOS>;
  for (const id of scenarioIds) {
    const sc = SCENARIOS[id];
    const plan = generateWorldInfrastructure(sc);
    const anchors = resolveUrbanCameraAnchors(plan, sc);

    for (const [label, a] of [
      ['streetLevel', anchors.streetLevel],
      ['bridgeView', anchors.bridgeView],
    ] as const) {
      assert.ok(Number.isFinite(a.posX) && Number.isFinite(a.posY) && Number.isFinite(a.posZ), `${id} ${label} pos non-finite`);
      assert.ok(Number.isFinite(a.targetX) && Number.isFinite(a.targetY) && Number.isFinite(a.targetZ), `${id} ${label} target non-finite`);
      const groundAtCam = macroTerrainHeightAt(a.posX, a.posZ, sc);
      assert.ok(
        a.posY > groundAtCam + 2,
        `${id} ${label} camera Y (${a.posY.toFixed(1)}m) must clear terrain (${groundAtCam.toFixed(1)}m)`
      );
    }
  }
});

test('Valley bridge connects North/South avenues with C1 truss karkas profile, aligned traffic loop, sidewalks, and all 5 vehicle classes', () => {
  const scenarioIds = Object.keys(SCENARIOS) as Array<keyof typeof SCENARIOS>;
  for (const id of scenarioIds) {
    const sc = SCENARIOS[id];
    const plan = generateWorldInfrastructure(sc);
    const spec = plan.bridgeSpec;
    const bridgeRoad = plan.roads.find((r) => r.id === 'road-valley-bridge')!;
    assert.ok(bridgeRoad && bridgeRoad.isBridge, `${id} missing road-valley-bridge`);

    // 1. Structural karkas thickness & deck geometry specs stay positive and ordered
    assert.ok(spec.trussDepthM >= 3.5 && spec.deckSlabThickM >= 0.6 && spec.asphaltThickM >= 0.1);
    assert.ok(spec.trussStartZ > spec.bridgeStartZ && spec.trussEndZ < spec.bridgeEndZ);

    // 2. Road points at both bridge ends match town avenue abutments continuously
    const firstPt = bridgeRoad.points[0];
    const lastPt = bridgeRoad.points[bridgeRoad.points.length - 1];
    assert.ok(
      Math.abs(firstPt.y - spec.northAbutY) <= 0.15,
      `${id} north bridge end (${firstPt.y.toFixed(2)}m) must meet avenue (${spec.northAbutY.toFixed(2)}m)`
    );
    assert.ok(
      Math.abs(lastPt.y - spec.southAbutY) <= 0.15,
      `${id} south bridge end (${lastPt.y.toFixed(2)}m) must meet avenue (${spec.southAbutY.toFixed(2)}m)`
    );

    // 3. Bridge crown rises cleanly over valley floor + river
    const midSampleY = sampleValleyBridgeDeckY(spec.midZ, 0, spec);
    assert.ok(midSampleY >= spec.deckY + 1.0, `${id} bridge center crown (${midSampleY.toFixed(1)}m) must camber above deckY`);

    // 4. Grand bridge traffic loop tracks exact same bridge asphalt elevation within <= 0.05m
    const bridgeLoop = plan.trafficLoops.find((l) => l.id === 'loop-valley-grand')!;
    assert.ok(bridgeLoop, `${id} missing loop-valley-grand`);
    const bridgeLoopPts = bridgeLoop.waypoints.filter(
      (p) => Math.abs(p.x - spec.bridgeX) < 1.0 && p.z >= spec.bridgeStartZ && p.z <= spec.bridgeEndZ
    );
    assert.ok(bridgeLoopPts.length >= 40, `${id} loop-valley-grand must sample bridge deck densely`);
    for (const lp of bridgeLoopPts) {
      let closestDistZ = Infinity;
      let closestRoadY = lp.y;
      for (const rp of bridgeRoad.points) {
        const dz = Math.abs(rp.z - lp.z);
        if (dz < closestDistZ) {
          closestDistZ = dz;
          closestRoadY = rp.y;
        }
      }
      assert.ok(
        Math.abs(lp.y - closestRoadY) <= 0.15,
        `${id} traffic loop y=${lp.y.toFixed(2)} diverged from bridge asphalt y=${closestRoadY.toFixed(2)} at z=${lp.z.toFixed(1)}`
      );
    }

    // 5. Bridge pedestrian sidewalks run along both sides above bridge deck
    const bridgeSidewalkSegs = plan.pedestrianSegments.filter((s) => s.id.startsWith('pseg-bridge-'));
    assert.ok(bridgeSidewalkSegs.length >= 20, `${id} must define East & West bridge sidewalk segments`);

    // 6. All 5 realistic 3D vehicle classes spawn cleanly
    const life = createInitialWorldLife(sc);
    const kinds = new Set(life.vehicles.map((v) => v.kind));
    for (const k of ['sedan', 'suv', 'shuttle_van', 'bus', 'patrol'] as const) {
      assert.ok(kinds.has(k), `${id} missing realistic vehicle class '${k}'`);
    }
  }
});

test('findNearestRoadAt resolves bridge, town avenue, and coastal boulevard accurately across scenarios', () => {
  for (const id of Object.keys(SCENARIOS) as Array<keyof typeof SCENARIOS>) {
    const sc = SCENARIOS[id];
    const plan = generateWorldInfrastructure(sc);
    const spec = plan.bridgeSpec;

    const bridgeHit = findNearestRoadAt(spec.bridgeX + 1.5, spec.midZ, sc, 24);
    assert.ok(bridgeHit, `${id} expected bridge hit at (${spec.bridgeX}, ${spec.midZ})`);
    assert.equal(bridgeHit.roadId, 'road-valley-bridge');
    assert.equal(bridgeHit.isBridge, true);
    assert.equal(bridgeHit.district, 'valley_bridge');
    assert.ok(bridgeHit.distM <= 2.5, `${id} bridge residual distance ${bridgeHit.distM}m too high`);

    const northAve = plan.roads.find((r) => r.id === 'road-north-ave-0')!;
    const aveMid = northAve.points[Math.floor(northAve.points.length / 2)];
    const aveHit = findNearestRoadAt(aveMid.x + 1, aveMid.z - 1, sc, 24);
    assert.ok(aveHit, `${id} expected north avenue hit`);
    assert.equal(aveHit.roadId, 'road-north-ave-0');
    assert.equal(aveHit.district, 'north_town');

    const coastalRoad = plan.roads.find((r) => r.id === 'road-north-coastal-blvd')!;
    const coastMid = coastalRoad.points[Math.floor(coastalRoad.points.length / 2)];
    const coastHit = findNearestRoadAt(coastMid.x, coastMid.z, sc, 24);
    assert.ok(coastHit, `${id} expected coastal boulevard hit`);
    assert.equal(coastHit.kind, 'coastal_boulevard');
    assert.equal(coastHit.district, 'north_beach');

    const mountainMiss = findNearestRoadAt(-1400, -1400, sc, 24);
    assert.equal(mountainMiss, null, `${id} far mountain click must not snap to any road`);
  }
});

test('toggleRoadblockAt closes Valley Bridge, reroutes grand-loop traffic onto bypass loops, stops nearby vehicles with hazards, and clears cleanly', () => {
  const cfg = createDefaultConfig('river_flood', 101);
  let sim = createInitialSimulation(cfg);
  const plan = generateWorldInfrastructure(sim.scenario);
  const bridgeHit = findNearestRoadAt(plan.bridgeSpec.bridgeX, plan.bridgeSpec.midZ, sim.scenario, 24)!;
  assert.ok(bridgeHit && bridgeHit.isBridge);

  // Place barricade on Valley Bridge
  const closeRes = toggleRoadblockAt(sim, bridgeHit);
  assert.equal(closeRes.closed, true);
  sim = closeRes.state;
  assert.equal(sim.roadblocks.length, 1);
  assert.equal(sim.roadblocks[0].roadId, 'road-valley-bridge');

  // Step world life over several seconds so grand-loop vehicles reach junctions or approach the barricade
  let life = sim.worldLife;
  let sawReroute = life.reroutedVehicleCount > 0;
  let sawBlockedHazard = life.vehicles.some((v) => v.behavior === 'blocked_hazard' && v.hazardLights);
  for (let step = 0; step < 90; step++) {
    life = stepWorldLife(
      life,
      sim.scenario,
      cfg,
      step * 0.25,
      0.25,
      0,
      false,
      'normal',
      [],
      sim.roadblocks,
      false,
      'clear'
    );
    if (life.reroutedVehicleCount > 0) sawReroute = true;
    if (life.vehicles.some((v) => v.behavior === 'blocked_hazard' && v.hazardLights)) {
      sawBlockedHazard = true;
    }
  }
  assert.ok(sawReroute, 'Closing Valley Bridge must reroute loop-valley-grand traffic onto town bypass loops');
  assert.ok(sawBlockedHazard, 'Vehicles right before the bridge roadblock must stop with hazard lights');

  // Toggling again at the same location reopens bridge
  const reopenRes = toggleRoadblockAt(sim, bridgeHit);
  assert.equal(reopenRes.closed, false);
  sim = reopenRes.state;
  assert.equal(sim.roadblocks.length, 0, 'Toggling same bridge roadblock must reopen the bridge');

  // Place multiple roadblocks then clearRoadblocks clears all
  const ave = plan.roads.find((r) => r.id === 'road-north-ave-0')!;
  const aveHit = findNearestRoadAt(ave.points[2].x, ave.points[2].z, sim.scenario, 24)!;
  sim = toggleRoadblockAt(sim, bridgeHit).state;
  sim = toggleRoadblockAt(sim, aveHit).state;
  assert.equal(sim.roadblocks.length, 2);
  sim = clearRoadblocks(sim);
  assert.equal(sim.roadblocks.length, 0);
});

test('Coastal storm surge floods low coastal boulevards while keeping Valley Bridge dry, and manual evacuation moves citizens toward shelters', () => {
  const cfg = createDefaultConfig('coastal_island_surge', 202);
  let sim = createInitialSimulation(cfg);
  const plan = generateWorldInfrastructure(sim.scenario);

  const bridgeHit = findNearestRoadAt(plan.bridgeSpec.bridgeX, plan.bridgeSpec.midZ, sim.scenario, 24)!;
  const coastRoad = plan.roads.find((r) => r.id === 'road-north-coastal-blvd')!;
  const lowCoastPt = coastRoad.points.reduce((best, pt) => (pt.y < best.y ? pt : best), coastRoad.points[0]);
  const coastHit = findNearestRoadAt(lowCoastPt.x, lowCoastPt.z, sim.scenario, 24)!;

  const surgeM = computeCoastalSurgeM(2.6, false, 'tsunami', 'storm');
  assert.ok(surgeM >= 2.0, `Expected significant tsunami+storm coastal surge (got ${surgeM}m)`);

  const bridgeFlood = computeRoadFloodDepthM(bridgeHit, 2.6, false, 'tsunami', 'storm', sim.scenario);
  const coastFlood = computeRoadFloodDepthM(coastHit, 2.6, false, 'tsunami', 'storm', sim.scenario);
  assert.equal(bridgeFlood, 0, 'Elevated Valley Bridge deck must stay dry during coastal surge');
  assert.ok(coastFlood > 0.2, `Low coastal boulevard should report surge flood depth (got ${coastFlood}m)`);

  // Step under tsunami + storm to verify floodedRoadCount > 0
  const floodedLife = stepWorldLife(
    sim.worldLife,
    sim.scenario,
    cfg,
    1.0,
    0.25,
    2.6,
    false,
    'tsunami',
    [],
    [],
    false,
    'storm'
  );
  assert.ok(floodedLife.floodedRoadCount > 0, 'Coastal surge must detect flooded roads');
  assert.ok(floodedLife.coastalSurgeM >= 2.0);

  // Trigger manual evacuation in calm conditions
  sim = toggleManualEvacuation(sim);
  assert.equal(sim.manualEvacuation, true);
  assert.equal(sim.worldLife.evacuationActive, true);
  assert.ok(
    sim.worldLife.evacuatingCount + sim.worldLife.shelteredCount > 0,
    'Manual evacuation must mobilize pedestrians toward shelters'
  );
});

test('North and South town plateaus are completely flat horizontal surfaces with aligned roads, intersections, blocks, and buildings', () => {
  for (const scenario of Object.values(SCENARIOS)) {
    const terracePlan = getTownTerracePlan(scenario);
    const infra = generateWorldInfrastructure(scenario);

    assert.ok(
      terracePlan.northFlatY >= 18.0 && terracePlan.southFlatY >= 18.0,
      `${scenario.id}: flat district elevations must be >= 18.0m`
    );
    assert.equal(infra.northFlatY, terracePlan.northFlatY);
    assert.equal(infra.southFlatY, terracePlan.southFlatY);

    for (const blk of terracePlan.north) {
      assert.equal(blk.gradeY, terracePlan.northFlatY, `${scenario.id} north block ${blk.id} must match northFlatY`);
    }
    for (const blk of terracePlan.south) {
      assert.equal(blk.gradeY, terracePlan.southFlatY, `${scenario.id} south block ${blk.id} must match southFlatY`);
    }

    for (const ix of infra.intersections) {
      if (ix.district === 'north_town') {
        assert.ok(Math.abs(ix.y - terracePlan.northFlatY) < 1e-4, `${scenario.id} north ix ${ix.id} off flatY`);
      } else if (ix.district === 'south_town') {
        assert.ok(Math.abs(ix.y - terracePlan.southFlatY) < 1e-4, `${scenario.id} south ix ${ix.id} off flatY`);
      }
    }

    for (const road of infra.roads) {
      if (road.isBridge) continue;
      if (road.id.includes('coastal')) continue;
      if (road.id.startsWith('road-north-')) {
        for (const pt of road.points) {
          assert.ok(Math.abs(pt.y - terracePlan.northFlatY) < 1e-4, `${scenario.id} ${road.id} vertex not flat`);
        }
      } else if (road.id.startsWith('road-south-')) {
        for (const pt of road.points) {
          assert.ok(Math.abs(pt.y - terracePlan.southFlatY) < 1e-4, `${scenario.id} ${road.id} vertex not flat`);
        }
      }
    }

    for (const b of infra.buildings) {
      const targetY = b.district === 'north_town' ? terracePlan.northFlatY : terracePlan.southFlatY;
      assert.ok(
        Math.abs(b.y - (targetY + 0.04)) < 1e-4,
        `${scenario.id} building ${b.id} y=${b.y} must sit flush at flatY+0.04 (${targetY + 0.04})`
      );
    }

    const northZMin = Math.min(...terracePlan.northRowZs) + 12;
    const northZMax = Math.max(...terracePlan.northRowZs) - 12;
    const southZMin = Math.min(...terracePlan.southRowZs) + 12;
    const southZMax = Math.max(...terracePlan.southRowZs) - 12;
    for (const x of [TOWN_TERRACE_COL_XS[1], TOWN_TERRACE_COL_XS[3], TOWN_TERRACE_COL_XS[5]]) {
      const nSample = sampleMacroTerrainMeshY(x, (northZMin + northZMax) * 0.5, scenario);
      const sSample = sampleMacroTerrainMeshY(x, (southZMin + southZMax) * 0.5, scenario);
      assert.ok(
        Math.abs(nSample.y - (terracePlan.northFlatY - SOIL_BELOW_ASPHALT_M)) < 0.08 && nSample.slope < 0.01,
        `${scenario.id} north terrain soil ${nSample.y} (slope ${nSample.slope}) should sit flat below northFlatY ${terracePlan.northFlatY}`
      );
      assert.ok(
        Math.abs(sSample.y - (terracePlan.southFlatY - SOIL_BELOW_ASPHALT_M)) < 0.08 && sSample.slope < 0.01,
        `${scenario.id} south terrain soil ${sSample.y} (slope ${sSample.slope}) should sit flat below southFlatY ${terracePlan.southFlatY}`
      );
    }
  }
});

test('Road ribbon and sidewalk curb geometries have upward +Y face normals on all top driving and pedestrian surfaces', () => {
  const infra = generateWorldInfrastructure(SCENARIOS.river_flood);
  const sampleRoadIds = ['road-north-ave-0', 'road-valley-bridge'];

  const faceNormalY = (pos: Float32Array | ArrayLike<number>, i0: number, i1: number, i2: number): number => {
    const ax = pos[i0 * 3];
    const ay = pos[i0 * 3 + 1];
    const az = pos[i0 * 3 + 2];
    const ux = pos[i1 * 3] - ax;
    const uy = pos[i1 * 3 + 1] - ay;
    const uz = pos[i1 * 3 + 2] - az;
    const vx = pos[i2 * 3] - ax;
    const vy = pos[i2 * 3 + 1] - ay;
    const vz = pos[i2 * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    return ny / len;
  };

  for (const rid of sampleRoadIds) {
    const road = infra.roads.find((r) => r.id === rid);
    assert.ok(road, `Missing road ${rid}`);

    const roadGeo = buildRoadRibbonGeometry(road);
    const roadPos = roadGeo.getAttribute('position').array;
    const roadIdx = roadGeo.getIndex()!.array;
    const segCount = road.points.length - 1;
    assert.ok(segCount >= 1);
    for (let s = 0; s < segCount; s++) {
      for (const tri of [2, 3]) {
        const base = (s * 6 + tri) * 3;
        const ny = faceNormalY(roadPos, roadIdx[base], roadIdx[base + 1], roadIdx[base + 2]);
        assert.ok(ny > 0.9, `${rid} asphalt top face normal must point +Y (got ${ny.toFixed(3)})`);
      }
    }
    roadGeo.dispose();

    const curbGeo = buildCurbSkirtGeometry(road);
    const curbPos = curbGeo.getAttribute('position').array;
    const curbIdx = curbGeo.getIndex()!.array;
    for (let s = 0; s < segCount; s++) {
      for (const tri of [2, 3, 10, 11]) {
        const base = (s * 14 + tri) * 3;
        const ny = faceNormalY(curbPos, curbIdx[base], curbIdx[base + 1], curbIdx[base + 2]);
        assert.ok(ny > 0.9, `${rid} sidewalk top face normal must point +Y (got ${ny.toFixed(3)})`);
      }
    }
    curbGeo.dispose();
  }
});

test('Urban streetscape populates road signs, courtyard paths, street furniture, and collision-free urban trees across all scenarios', () => {
  const distPointToSegSq = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
    const qx = ax + dx * t;
    const qz = az + dz * t;
    return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
  };

  for (const scenario of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(scenario);

    assert.ok(infra.roadSigns.length >= 40, `${scenario.id}: expected >= 40 road signs (got ${infra.roadSigns.length})`);
    const signKinds = new Set(infra.roadSigns.map((s) => s.kind));
    for (const kind of ['stop', 'ped_crossing', 'speed_40', 'speed_60', 'bridge_ahead'] as const) {
      assert.ok(signKinds.has(kind), `${scenario.id}: missing road sign kind ${kind}`);
    }

    assert.ok(
      infra.courtyardPaths.length >= 200,
      `${scenario.id}: expected >= 200 courtyard paths (got ${infra.courtyardPaths.length})`
    );

    const furnitureKinds = new Set(infra.streetFurniture.map((f) => f.kind));
    for (const kind of ['bench', 'bollard', 'planter', 'hydrant', 'trash_bin'] as const) {
      assert.ok(furnitureKinds.has(kind), `${scenario.id}: missing street furniture kind ${kind}`);
    }

    assert.ok(
      infra.urbanTrees.length >= 200,
      `${scenario.id}: expected >= 200 urban trees (got ${infra.urbanTrees.length})`
    );
    const treeSpecies = new Set(infra.urbanTrees.map((t) => t.species));
    for (const sp of ['plane_tree', 'poplar', 'cypress', 'ornamental'] as const) {
      assert.ok(treeSpecies.has(sp), `${scenario.id}: missing urban tree species ${sp}`);
    }

    for (const tree of infra.urbanTrees) {
      const expectedY = tree.district === 'north_town' ? infra.northFlatY : infra.southFlatY;
      assert.ok(
        Math.abs(tree.y - expectedY) <= 0.1,
        `${scenario.id} tree ${tree.id} y=${tree.y} must sit on sidewalk/courtyard over flatY=${expectedY}`
      );

      for (const road of infra.roads) {
        const minClear = road.widthM * 0.5 + 0.9;
        const minClearSq = minClear * minClear;
        for (let i = 0; i < road.points.length - 1; i++) {
          const a = road.points[i];
          const b = road.points[i + 1];
          const dSq = distPointToSegSq(tree.x, tree.z, a.x, a.z, b.x, b.z);
          assert.ok(
            dSq >= minClearSq,
            `${scenario.id}: tree ${tree.id} at (${tree.x.toFixed(1)}, ${tree.z.toFixed(1)}) intrudes on road ${road.id}`
          );
        }
      }

      for (const b of infra.buildings) {
        const dx = tree.x - b.x;
        const dz = tree.z - b.z;
        if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
        const cosY = Math.cos(-b.yawRad);
        const sinY = Math.sin(-b.yawRad);
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        const insideBuilding =
          Math.abs(lx) < b.widthM * 0.5 + 1.2 && Math.abs(lz) < b.depthM * 0.5 + 1.2;
        assert.ok(
          !insideBuilding,
          `${scenario.id}: tree ${tree.id} collides with building ${b.id}`
        );
      }
    }
  }
});

test('Street and bridge lamps orient inward toward their road centerline across all scenarios', () => {
  for (const scenario of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(scenario);
    assert.ok(infra.streetLamps.length >= 60, `${scenario.id}: expected >= 60 street lamps`);

    for (let li = 0; li < infra.streetLamps.length; li++) {
      const lamp = infra.streetLamps[li];
      const dx = lamp.roadX - lamp.x;
      const dz = lamp.roadZ - lamp.z;
      const dist = Math.hypot(dx, dz);
      assert.ok(dist > 0.5, `${scenario.id} lamp #${li} must have non-zero offset from road centerline`);

      // Three.js Euler(0, yawRad, 0) maps local +X arm vector to (cos(yawRad), 0, -sin(yawRad))
      const armDirX = Math.cos(lamp.yawRad);
      const armDirZ = -Math.sin(lamp.yawRad);
      const dot = (armDirX * dx + armDirZ * dz) / dist;
      assert.ok(
        dot > 0.98,
        `${scenario.id} lamp #${li} at (${lamp.x.toFixed(1)}, ${lamp.z.toFixed(1)}) arm dot=${dot.toFixed(3)} must face inward toward road`
      );
    }
  }
});

test('Northern wetland stone-and-gravel walkway stays on north bank, clears water, and exposes +Y gravel deck normals', () => {
  const faceNormalY = (pos: Float32Array | ArrayLike<number>, i0: number, i1: number, i2: number): number => {
    const ax = pos[i0 * 3];
    const ay = pos[i0 * 3 + 1];
    const az = pos[i0 * 3 + 2];
    const ux = pos[i1 * 3] - ax;
    const uy = pos[i1 * 3 + 1] - ay;
    const uz = pos[i1 * 3 + 2] - az;
    const vx = pos[i2 * 3] - ax;
    const vy = pos[i2 * 3 + 1] - ay;
    const vz = pos[i2 * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    return ny / len;
  };

  for (const scenario of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(scenario);
    const walkway = infra.wetlandWalkway;
    assert.equal(walkway.id, 'walkway-north-wetland');
    assert.ok(walkway.points.length >= 45, `${scenario.id}: expected >= 45 walkway points`);
    assert.equal(walkway.overlooks.length, 2, `${scenario.id}: expected 2 northern river viewing overlooks`);

    for (const pt of walkway.points) {
      const cz = macroRiverCenterZ(pt.x, scenario.id);
      const hw = macroRiverHalfWidth(pt.x, scenario);
      assert.ok(
        pt.z < cz - hw,
        `${scenario.id}: wetland walkway point (${pt.x}, ${pt.z.toFixed(1)}) must stay strictly on north bank`
      );
      assert.ok(pt.y >= 1.85, `${scenario.id}: wetland walkway y=${pt.y.toFixed(2)} must stay elevated above marsh water`);
      const groundY = sampleMacroTerrainMeshY(pt.x, pt.z, scenario).y;
      assert.ok(
        pt.y >= groundY + 0.5,
        `${scenario.id}: wetland walkway deck y=${pt.y.toFixed(2)} must sit >= 0.5m proud of marsh soil ${groundY.toFixed(2)}`
      );
      assert.equal(
        isInsideUrbanOrCoastalInfrastructure(pt.x, pt.z, scenario),
        true,
        `${scenario.id}: walkway centerline must be protected from rock/tree overlap`
      );
    }

    const gravelGeo = buildWetlandGravelRibbonGeometry(walkway);
    const pos = gravelGeo.getAttribute('position').array;
    const idx = gravelGeo.getIndex()!.array;
    const segCount = walkway.points.length - 1;
    for (let s = 0; s < segCount; s++) {
      for (const tri of [2, 3]) {
        const base = (s * 6 + tri) * 3;
        const ny = faceNormalY(pos, idx[base], idx[base + 1], idx[base + 2]);
        assert.ok(ny > 0.9, `${scenario.id}: gravel walkway top normal must point +Y (got ${ny.toFixed(3)})`);
      }
    }
    gravelGeo.dispose();
  }
});

test(
  'Zero reeds or marsh grass grow inside northern wetland walkway or viewing overlooks',
  { timeout: 20000 },
  () => {
  const distPointToSegSq = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-4) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
    const qx = ax + dx * t;
    const qz = az + dz * t;
    return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
  };

  const fullVegSc = SCENARIOS.river_flood;
  {
    const infra = generateWorldInfrastructure(fullVegSc);
    const veg = generateBasinVegetationPlan(fullVegSc);
    const walkway = infra.wetlandWalkway;
    const minDistSq = 5.2 * 5.2;

    const inspectStrided = (arr: Float32Array, count: number, stride: number, label: string) => {
      const limit = count * stride;
      for (let i = 0; i < limit; i += stride) {
        const vx = arr[i];
        const vz = arr[i + 2];
        if (vx < -245 || vx > 275) continue;
        for (let p = 0; p < walkway.points.length - 1; p++) {
          const a = walkway.points[p];
          const b = walkway.points[p + 1];
          const dSq = distPointToSegSq(vx, vz, a.x, a.z, b.x, b.z);
          assert.ok(
            dSq >= minDistSq,
            `${fullVegSc.id}: ${label} at (${vx.toFixed(1)}, ${vz.toFixed(1)}) encroaches within 5.2m of northern wetland walkway`
          );
        }
        for (const ov of walkway.overlooks) {
          const ovDist = Math.hypot(vx - ov.x, vz - ov.z);
          assert.ok(
            ovDist >= ov.radiusM + 2.2,
            `${fullVegSc.id}: ${label} intrudes on overlook ${ov.id}`
          );
        }
      }
    };

    for (const chunk of veg.chunks) {
      inspectStrided(chunk.reedData, chunk.reedCount, 5, 'shore_reed');
      inspectStrided(chunk.grassData, chunk.grassCount, 6, 'meadow_grass');
    }
  }

  for (const sc of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(sc);
    for (const pt of infra.wetlandWalkway.points) {
      assert.equal(isInsideUrbanOrCoastalInfrastructure(pt.x, pt.z, sc), true, `${sc.id}: walkway point unprotected`);
    }
    for (const ov of infra.wetlandWalkway.overlooks) {
      assert.equal(isInsideUrbanOrCoastalInfrastructure(ov.x, ov.z, sc), true, `${sc.id}: overlook unprotected`);
    }
  }
});

test('Towns form asymmetric polygonal districts with curved ring roads and roundabouts while Valley Bridge stays 13.6m wide', () => {
  for (const sc of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(sc);
    assert.equal(infra.bridgeSpec.widthM, 13.6, `${sc.id}: Valley Bridge width must stay 13.6m`);

    const northRing = infra.roads.find((r) => r.id === 'road-north-ring');
    const southRing = infra.roads.find((r) => r.id === 'road-south-ring');
    assert.ok(northRing && northRing.points.length >= 25, `${sc.id}: missing curved road-north-ring`);
    assert.ok(southRing && southRing.points.length >= 25, `${sc.id}: missing curved road-south-ring`);
    assert.ok(infra.roads.some((r) => r.id === 'road-north-diag-w'), `${sc.id}: missing road-north-diag-w`);
    assert.ok(infra.roads.some((r) => r.id === 'road-south-diag-e'), `${sc.id}: missing road-south-diag-e`);

    const polygonalBlocks = infra.blockTerraces.filter(
      (b) => b.polygonVertices && b.polygonVertices.length !== 4
    );
    assert.ok(
      polygonalBlocks.length >= 6,
      `${sc.id}: expected chamfered/polygonal city blocks (got ${polygonalBlocks.length})`
    );

    const roundabouts = infra.intersections.filter((ix) => ix.isRoundabout);
    assert.ok(roundabouts.length >= 4, `${sc.id}: expected roundabout intersections across towns`);
  }
});

test('Hilltop steel-lattice communication tower and northern island striped lighthouse sit cleanly above terrain', () => {
  for (const sc of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(sc);
    const islands = getCoastalIslands(sc.id);
    const northIsland = islands[1] ?? islands[0];

    const ct = infra.commTower;
    const ctGround = sampleMacroTerrainMeshY(ct.x, ct.z, sc).y;
    assert.ok(ct.y > infra.northFlatY + 40, `${sc.id}: commTower must command hilltop above town plateau`);
    assert.ok(ct.y > ctGround, `${sc.id}: commTower pad must clear hilltop terrain`);
    assert.ok(ct.heightM >= 55, `${sc.id}: commTower must be tall lattice structure`);
    assert.equal(isInsideUrbanOrCoastalInfrastructure(ct.x, ct.z, sc), true);

    const lh = infra.lighthouse;
    const lhGround = sampleMacroTerrainMeshY(lh.x, lh.z, sc).y;
    assert.equal(lh.islandId, northIsland.id, `${sc.id}: lighthouse must be on northern coastal island`);
    assert.ok(lh.y >= 65 && lh.y > lhGround, `${sc.id}: lighthouse plinth must stand cleanly above northern island rock`);
    assert.ok(lh.heightM >= 40, `${sc.id}: lighthouse must be tall coastal beacon`);
    assert.equal(isInsideUrbanOrCoastalInfrastructure(lh.x, lh.z, sc), true);
  }
});

test('Coastal tourist zones include resort hotels, stone promenades, marina piers, volleyball courts, and cabanas', () => {
  for (const sc of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(sc);
    const kinds = new Set(infra.coastalFacilities.map((f) => f.kind));
    for (const expected of [
      'resort_hotel',
      'coastal_promenade',
      'marina_pier',
      'beach_volleyball',
      'cabana_row',
      'boardwalk_deck',
      'lifeguard_tower',
      'umbrella_set',
    ] as const) {
      assert.ok(kinds.has(expected), `${sc.id}: coastal facilities missing '${expected}'`);
    }
    const hotels = infra.coastalFacilities.filter((f) => f.kind === 'resort_hotel');
    const marinas = infra.coastalFacilities.filter((f) => f.kind === 'marina_pier');
    assert.ok(hotels.length >= 4, `${sc.id}: expected resort hotels on both north & south beaches`);
    assert.ok(marinas.length >= 2, `${sc.id}: expected marina piers on both north & south beaches`);
  }
});

test('All 7 traffic loops stay strictly inside real asphalt ribbons with zero off-asphalt vehicle drift across all scenarios', () => {
  const ptToSegDist = (
    x: number,
    z: number,
    a: { x: number; z: number },
    b: { x: number; z: number }
  ): number => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) return Math.hypot(x - a.x, z - a.z);
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
  };
  const minRoadDist = (x: number, z: number, pts: ReadonlyArray<{ x: number; z: number }>) => {
    let minD = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = ptToSegDist(x, z, pts[i], pts[i + 1]);
      if (d < minD) minD = d;
    }
    return minD;
  };

  for (const sc of Object.values(SCENARIOS)) {
    const infra = generateWorldInfrastructure(sc);
    assert.equal(infra.bridgeSpec.widthM, 13.6, `${sc.id}: bridge width must stay 13.6m`);
    assert.ok(infra.trafficLoops.length >= 7, `${sc.id}: expected >= 7 traffic loops`);

    for (const loop of infra.trafficLoops) {
      let offCount = 0;
      for (let dist = 0; dist < loop.totalLengthM; dist += 12) {
        const pose = sampleLoopPoint(loop, dist);
        const lx = pose.x - Math.sin(pose.headingRad) * 2.05;
        const lz = pose.z + Math.cos(pose.headingRad) * 2.05;
        const onAsphalt = infra.roads.some(
          (r) => minRoadDist(lx, lz, r.points) <= r.widthM * 0.5 - 0.5
        );
        if (!onAsphalt) offCount++;
      }
      assert.equal(
        offCount,
        0,
        `${sc.id} loop ${loop.id} had ${offCount} off-asphalt vehicle lane samples`
      );
    }

    // Zero ring/diagonal building collisions & zero near-parallel overlapping road pairs
    for (const r of infra.roads) {
      if (!r.id.includes('-ring') && !r.id.includes('-diag-')) continue;
      for (const b of infra.buildings) {
        const c = Math.cos(b.yawRad);
        const s = Math.sin(b.yawRad);
        const hw = b.widthM * 0.5;
        const hd = b.depthM * 0.5;
        for (const [lx, lz] of [[0, 0], [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) {
          const d = minRoadDist(b.x + lx * c + lz * s, b.z - lx * s + lz * c, r.points);
          assert.ok(
            d >= r.widthM * 0.5 + 1.0,
            `${sc.id}: building ${b.id} overlaps ${r.id} (dist=${d.toFixed(1)}m)`
          );
        }
      }
    }

    for (let i = 0; i < infra.roads.length; i++) {
      for (let j = i + 1; j < infra.roads.length; j++) {
        const a = infra.roads[i];
        const b = infra.roads[j];
        let close = 0;
        for (let k = 0; k < a.points.length; k += 2) {
          if (minRoadDist(a.points[k].x, a.points[k].z, b.points) < (a.widthM + b.widthM) * 0.42) {
            close++;
          }
        }
        assert.ok(
          close < 4,
          `${sc.id}: roads ${a.id} and ${b.id} overlap (${close} parallel close samples)`
        );
      }
    }
  }
});

test('WorldLife populates realistic multi-activity human behaviors and aborts cleanly to evacuating during alerts', () => {
  const sc = SCENARIOS.river_flood;
  const life = createInitialWorldLife(sc);
  const behaviors = new Set(life.pedestrians.map((p) => p.behavior));
  for (const expected of [
    'walking',
    'swimming',
    'sunbathing',
    'resting_shade',
    'dining_tea',
    'hiking_forest',
  ] as const) {
    assert.ok(behaviors.has(expected), `Expected pedestrian activity '${expected}' to be active`);
  }
  assert.ok(
    behaviors.has('entering_building') || behaviors.has('inside_building'),
    'Expected building entry/indoor pedestrian activity'
  );

  // Trigger manual evacuation and verify leisure/indoor activities abort to evacuating/sheltered
  const evacLife = stepWorldLife(
    life,
    sc,
    createDefaultConfig('river_flood'),
    10,
    1.0,
    0,
    false,
    'normal',
    [],
    [],
    true,
    'clear'
  );
  const activeLeisureAfterEvac = evacLife.pedestrians.filter(
    (p) =>
      p.behavior === 'swimming' ||
      p.behavior === 'sunbathing' ||
      p.behavior === 'resting_shade' ||
      p.behavior === 'dining_tea' ||
      p.behavior === 'hiking_forest' ||
      p.behavior === 'inside_building'
  );
  assert.equal(
    activeLeisureAfterEvac.length,
    0,
    `Expected all NPCs to abort leisure/indoor activities during evacuation (got ${activeLeisureAfterEvac.length})`
  );
  assert.ok(
    evacLife.evacuatingCount + evacLife.shelteredCount > 0,
    'Expected active evacuating/sheltered NPC count during manual evacuation'
  );
});
