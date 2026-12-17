import assert from 'node:assert/strict';
import test from 'node:test';
import { SCENARIOS } from '@/lib/sim/scenarios';
import { getMountainLakeInfo } from '@/lib/sim/hydrology';
import { validateGltfBinary } from './gltfValidation';
import {
  computeModelPlacementTransform,
  findLibraryModelByName,
  normalizeLocationId,
  resolveWorldPlacement,
} from './placement';

test('findLibraryModelByName matches exact, case-insensitive, and partial names', () => {
  const models = [
    { id: '1', name: "Yangi To'g'on", fileName: 'arch_dam.glb' },
    { id: '2', name: 'GES Turbina Binosi', fileName: 'hydro_plant.gltf' },
    { id: '3', name: 'Qutqaruv Minora', fileName: 'watchtower.glb' },
    { id: '4', name: 'hitem3d', fileName: 'hitem3d_rescue_vessel.glb' },
  ];

  assert.equal(findLibraryModelByName(models, "Yangi To'g'on")?.id, '1');
  assert.equal(findLibraryModelByName(models, 'yangi togon')?.id, '1');
  assert.equal(findLibraryModelByName(models, 'GES Turbina')?.id, '2');
  assert.equal(findLibraryModelByName(models, 'watchtower')?.id, '3');
  assert.equal(findLibraryModelByName(models, 'hitem3d')?.id, '4');
  assert.equal(findLibraryModelByName(models, 'HITEM3D model')?.id, '4');
  assert.equal(findLibraryModelByName(models, 'nonexistent_xyz'), null);
});

test('normalizeLocationId handles Uzbek and English landmark phrases including USV replacement', () => {
  assert.equal(normalizeLocationId("to'g'on o'rniga"), 'dam');
  assert.equal(normalizeLocationId("Muzlik ko'li qirg'og'iga"), 'lake_shore');
  assert.equal(normalizeLocationId("Muzlik ko'liga"), 'lake');
  assert.equal(normalizeLocationId('qutqaruv stansiyasi yoniga'), 'rescue_station');
  assert.equal(normalizeLocationId("daryo-dengiz qo'shilishi"), 'confluence');
  assert.equal(normalizeLocationId('daryo markaziga'), 'river_sar');
  assert.equal(normalizeLocationId("tog' cho'qqisiga"), 'mountain_peak');
  assert.equal(normalizeLocationId('usv'), 'usv');
  assert.equal(normalizeLocationId("USV bilan almashtir, kema o'rniga"), 'usv');
  assert.equal(normalizeLocationId('dron o‘rniga'), 'drone');
});

test('resolveWorldPlacement resolves dam with replaceDam=true, usv with replaceUsv=true, and grounds terrain spots', () => {
  const scenario = SCENARIOS.river_flood;

  const usvSpot = resolveWorldPlacement('usv', scenario);
  assert.equal(usvSpot.locationId, 'usv');
  assert.equal(usvSpot.x, scenario.usvStart.x);
  assert.equal(usvSpot.z, scenario.usvStart.z);
  assert.equal(usvSpot.defaultTargetSizeM, 3.9);
  assert.equal(usvSpot.defaultReplaceUsv, true);
  assert.equal(usvSpot.defaultReplaceDam, false);

  const droneSpot = resolveWorldPlacement('drone', scenario);
  assert.equal(droneSpot.locationId, 'drone');
  assert.equal(droneSpot.x, scenario.droneStart.x);
  assert.equal(droneSpot.y, scenario.droneStart.y);
  assert.equal(droneSpot.z, scenario.droneStart.z);
  assert.equal(droneSpot.defaultTargetSizeM, 2.8);
  assert.equal(droneSpot.defaultReplaceDrone, true);
  assert.equal(droneSpot.defaultReplaceUsv, false);

  const damSpot = resolveWorldPlacement("to'g'on o'rniga", scenario);
  assert.equal(damSpot.locationId, 'dam');
  assert.equal(damSpot.x, -2080);
  assert.equal(damSpot.y, 346);
  assert.equal(damSpot.defaultReplaceDam, true);
  assert.equal(damSpot.defaultReplaceUsv, false);

  const lakeSpot = resolveWorldPlacement('lake', scenario);
  assert.equal(lakeSpot.locationId, 'lake');
  assert.equal(lakeSpot.y, getMountainLakeInfo(scenario).surfaceY);
  assert.equal(lakeSpot.defaultReplaceDam, false);
  assert.equal(lakeSpot.defaultReplaceUsv, false);

  const customSpot = resolveWorldPlacement('custom', scenario, { x: -45, z: 32 });
  assert.equal(customSpot.locationId, 'custom');
  assert.equal(customSpot.x, -45);
  assert.equal(customSpot.z, 32);
  assert.ok(customSpot.y >= 0);
});

test('computeModelPlacementTransform normalizes scale and seats minY flush on anchorY', () => {
  const tf = computeModelPlacementTransform(
    { minX: -1, minY: -0.5, minZ: -1, maxX: 1, maxY: 1.5, maxZ: 1 },
    20,
    { x: -2080, y: 346, z: -120 },
    1,
    0
  );

  assert.equal(tf.uniformScale, 10);
  assert.equal(tf.positionY, 351);
  assert.equal(tf.positionX, -2080);
  assert.equal(tf.positionZ, -120);
});

test('computeModelPlacementTransform submerges exactly 25% of model height below water surface', () => {
  // Model with bounding box minY = 0, maxY = 8 (height = 8), span = 8
  const targetSizeM = 16; // scaled up by uniformScale = 16 / 8 = 2
  const bbox = { minX: -2, minY: 0, minZ: -2, maxX: 2, maxY: 8, maxZ: 2 };
  const waterSurfaceY = 50.0;

  const tf = computeModelPlacementTransform(
    bbox,
    targetSizeM,
    { x: 100, y: 0, z: 200 },
    1,
    0,
    waterSurfaceY
  );

  const worldHeight = (bbox.maxY - bbox.minY) * tf.uniformScale; // 8 * 2 = 16 meters
  const modelBottomY = tf.positionY + bbox.minY * tf.uniformScale; // tf.positionY + 0
  const modelTopY = tf.positionY + bbox.maxY * tf.uniformScale; // tf.positionY + 16

  assert.equal(worldHeight, 16);
  // 25% of 16m is 4m below water surface (50 - 4 = 46)
  assert.equal(modelBottomY, 46.0);
  // 75% of 16m is 12m above water surface (50 + 12 = 62)
  assert.equal(modelTopY, 62.0);

  const submergedHeight = waterSurfaceY - modelBottomY;
  const ratio = submergedHeight / worldHeight;
  assert.equal(ratio, 0.25);
});

test('validateGltfBinary accepts valid GLB/GLTF and rejects ZIP and Blender files', () => {
  // Valid GLB header ("glTF", version 2, length 20)
  const glb = new ArrayBuffer(20);
  const glbView = new DataView(glb);
  glbView.setUint8(0, 0x67);
  glbView.setUint8(1, 0x6c);
  glbView.setUint8(2, 0x54);
  glbView.setUint8(3, 0x46);
  glbView.setUint32(4, 2, true);
  assert.deepEqual(validateGltfBinary(glb, 'dam.glb'), { valid: true, format: 'glb' });

  // Valid GLTF JSON
  const gltfBytes = new TextEncoder().encode(
    JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }] })
  );
  assert.deepEqual(validateGltfBinary(gltfBytes.buffer, 'scene.gltf'), {
    valid: true,
    format: 'gltf',
  });

  // ZIP archive ("PK\x03\x04...")
  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const zipRes = validateGltfBinary(zipBytes.buffer, 'grass_medium_01_4k.blend.zip');
  assert.equal(zipRes.valid, false);
  if (!zipRes.valid) assert.match(zipRes.reason, /ZIP/i);

  // Zstandard compressed .blend (0x28 0xB5 0x2F 0xFD)
  const blendBytes = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const blendRes = validateGltfBinary(blendBytes.buffer, 'grass_medium_01_4k.blend');
  assert.equal(blendRes.valid, false);
  if (!blendRes.valid) assert.match(blendRes.reason, /Blender/i);
});
