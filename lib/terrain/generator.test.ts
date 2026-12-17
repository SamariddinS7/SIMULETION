import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTerrainBiome,
  extractCrossSection,
  generateTerrainData,
  sampleTerrainBilinear,
} from './generator';
import { DEFAULT_TERRAIN_PARAMS } from './types';

test('generates continuous 10km x 6km terrain with two dominant peaks and deep central valley', () => {
  const data = generateTerrainData({
    ...DEFAULT_TERRAIN_PARAMS,
    quality: 'low',
  });

  assert.equal(data.widthM, 10000);
  assert.equal(data.depthM, 6000);
  assert.equal(data.elevations.length, data.cols * data.rows);
  assert.equal(data.slopesDeg.length, data.cols * data.rows);
  assert.equal(data.flowAccum.length, data.cols * data.rows);

  // Max elevation should calibrate cleanly to ~4,320 m
  assert.ok(
    data.stats.maxElevationM > 4100 && data.stats.maxElevationM < 4550,
    `Expected max elevation ~4320m, got ${data.stats.maxElevationM}`
  );
  // Both left and right peaks must exist and right peak should be taller
  assert.ok(data.stats.peakLeftM > 3200, `Left peak too low: ${data.stats.peakLeftM}`);
  assert.ok(data.stats.peakRightM > data.stats.peakLeftM, 'Right peak should dominate left peak');

  // Deep central valley between the two peaks should be dramatically lower than summits
  const valleySample = sampleTerrainBilinear(data, 0, 200);
  assert.ok(
    valleySample.elevationM < 900,
    `Central valley elevation should be low, got ${valleySample.elevationM}`
  );

  // Coastal ocean at +Z should drop below sea level (0m)
  const oceanSample = sampleTerrainBilinear(data, 0, 2850);
  assert.ok(
    oceanSample.elevationM < -5,
    `Ocean seabed at +Z should be submerged, got ${oceanSample.elevationM}`
  );
});

test('traces continuous downstream river path and tributaries to sea level', () => {
  const data = generateTerrainData({
    ...DEFAULT_TERRAIN_PARAMS,
    quality: 'low',
  });

  assert.ok(data.riverPath.length > 50, 'River path should have dense waypoints');
  const head = data.riverPath[0];
  const mouth = data.riverPath[data.riverPath.length - 1];
  assert.ok(head.y > 700, `River headwater should start high in the mountains, got ${head.y}`);
  assert.ok(mouth.y <= 5, `River mouth should reach sea level, got ${mouth.y}`);
  assert.ok(data.tributaryPaths.length >= 2, 'Should generate mountain tributaries');

  // Monotonic non-increasing river gradient
  for (let i = 1; i < data.riverPath.length; i++) {
    assert.ok(
      data.riverPath[i].y <= data.riverPath[i - 1].y + 1e-4,
      `River should flow monotonically downhill at index ${i}`
    );
  }
});

test('extracts accurate cross-section and classifies biomes deterministically', () => {
  const data = generateTerrainData({
    ...DEFAULT_TERRAIN_PARAMS,
    quality: 'low',
  });

  const sectionX = extractCrossSection(data, 'x', 0.42, 120);
  assert.equal(sectionX.length, 120);
  const maxInSection = Math.max(...sectionX.map((s) => s.elevationM));
  assert.ok(maxInSection > 2400, 'Cross-section across peaks should capture high elevation');

  assert.equal(
    classifyTerrainBiome(-20, 5, 0.1, DEFAULT_TERRAIN_PARAMS),
    'Deep Ocean Shelf'
  );
  assert.equal(
    classifyTerrainBiome(6, 3, 0.1, DEFAULT_TERRAIN_PARAMS),
    'Coastal Sand & Beach'
  );
  assert.equal(
    classifyTerrainBiome(4100, 18, 0.05, DEFAULT_TERRAIN_PARAMS),
    'Snowpack & Summit'
  );
  assert.equal(
    classifyTerrainBiome(450, 14, 0.1, DEFAULT_TERRAIN_PARAMS),
    'Green Foothill Forest'
  );
});
