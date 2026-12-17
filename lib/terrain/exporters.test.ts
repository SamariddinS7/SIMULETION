import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTerrainCsvString, encode16BitPngHeightmap } from './exporters';
import { generateTerrainData } from './generator';
import { DEFAULT_TERRAIN_PARAMS } from './types';

test('encodes valid 16-bit grayscale PNG heightmap', () => {
  const data = generateTerrainData({ ...DEFAULT_TERRAIN_PARAMS, quality: 'low' });
  const png = encode16BitPngHeightmap(data);

  // Check PNG signature
  assert.deepEqual(Array.from(png.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  // Check IHDR width, height, and bit depth = 16
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.equal(view.getUint32(16, false), data.cols);
  assert.equal(view.getUint32(20, false), data.rows);
  assert.equal(png[24], 16); // bit depth 16
  assert.equal(png[25], 0);  // grayscale
});

test('formats coordinate-consistent elevation CSV rows', () => {
  const data = generateTerrainData({ ...DEFAULT_TERRAIN_PARAMS, quality: 'low' });
  const csv = buildTerrainCsvString(data, 4);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'x_m,z_m,elevation_m,slope_deg,flow_accum');
  assert.ok(lines.length > 200);
  const parts = lines[1].split(',');
  assert.equal(parts.length, 5);
  assert.ok(!Number.isNaN(Number(parts[2])));
});
