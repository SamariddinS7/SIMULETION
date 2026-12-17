import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFoundationsToTerrainMesh,
  computeModelFootprint,
  extractBottomFootprintMask,
  sampleElevationWithFoundations,
} from './terrainFoundation';

test('computeModelFootprint calculates scaled half extents and rotation', () => {
  const bbox = { minX: -5, minZ: -10, maxX: 5, maxZ: 10 };
  const fp = computeModelFootprint(bbox, 2, { x: 50, y: 320, z: -80 }, 90, 'test-inst-1');

  assert.equal(fp.instanceId, 'test-inst-1');
  assert.equal(fp.centerX, 50);
  assert.equal(fp.centerZ, -80);
  assert.equal(fp.baseElevationY, 320);
  assert.equal(fp.halfWidthM, 10); // 10 * 2 * 0.5 = 10
  assert.equal(fp.halfDepthM, 20); // 20 * 2 * 0.5 = 20
  assert.ok(Math.abs(fp.rotationRad - Math.PI / 2) < 1e-4);
});

test('sampleElevationWithFoundations flattens ground inside footprint parallel to base', () => {
  const fp = {
    instanceId: 'land-model-1',
    centerX: 0,
    centerZ: 0,
    halfWidthM: 10,
    halfDepthM: 10,
    rotationRad: 0,
    baseElevationY: 100, // flat bottom elevation of the upright model
    blendDistanceM: 5,
  };

  // Inside footprint: exact flat base elevation
  assert.equal(sampleElevationWithFoundations(0, 0, 115, [fp]), 100);
  assert.equal(sampleElevationWithFoundations(5, -5, 120, [fp]), 100);
  assert.equal(sampleElevationWithFoundations(-9.9, 9.9, 90, [fp]), 100);

  // Outside footprint but within blend zone: smoothly blends between 100 and natural elevation
  const blended = sampleElevationWithFoundations(12.5, 0, 120, [fp]); // 2.5m outside out of 5m
  assert.ok(blended > 100 && blended < 120);

  // Far outside footprint: returns natural elevation untouched
  assert.equal(sampleElevationWithFoundations(50, 50, 140, [fp]), 140);
});

test('applyFoundationsToTerrainMesh modifies terrain mesh vertices under the upright model', () => {
  // Mock terrain mesh with a small grid
  const xs = new Float32Array([-10, 0, 10]);
  const zs = new Float32Array([-10, 0, 10]);
  const segX = 2;
  const segZ = 2;
  const count = (segX + 1) * (segZ + 1); // 9 vertices
  const baseHeights = new Float32Array([
    10, 20, 30,
    40, 50, 60,
    70, 80, 90,
  ]);

  const yPositions = Float32Array.from(baseHeights);
  const mockMesh = {
    geometry: {
      attributes: {
        position: {
          getX: (i: number) => xs[i % 3],
          getY: (i: number) => yPositions[i],
          getZ: (i: number) => zs[Math.floor(i / 3)],
          setY: (i: number, val: number) => {
            yPositions[i] = val;
          },
          count,
          needsUpdate: false,
        },
      },
      computeVertexNormals: () => {},
    },
  };

  const footprint = {
    instanceId: 'model-a',
    centerX: 0,
    centerZ: 0,
    halfWidthM: 5,
    halfDepthM: 5,
    rotationRad: 0,
    baseElevationY: 45, // level platform
    blendDistanceM: 10,
  };

  applyFoundationsToTerrainMesh(mockMesh, baseHeights, [footprint], { xs, zs, segX, segZ });

  // Center vertex (index 4 at x=0, z=0) must be exactly leveled to 45
  assert.equal(mockMesh.geometry.attributes.position.getY(4), 45);

  // Restoring when no footprints:
  applyFoundationsToTerrainMesh(mockMesh, baseHeights, [], { xs, zs, segX, segZ });
  assert.equal(mockMesh.geometry.attributes.position.getY(4), 50); // back to pristine base height
});

test('extractBottomFootprintMask conforms strictly to exact L-shaped 2D bottom contour without flattening concave cutout', async () => {
  const THREE = await import('three');
  const group = new THREE.Group();

  // Build an L-shaped base out of two thin floor slabs sitting at y = 0..1:
  // Wing 1: x in [-10..10], z in [-10..-2]
  const wing1 = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1, 8),
    new THREE.MeshBasicMaterial()
  );
  wing1.position.set(0, 0.5, -6);

  // Wing 2: x in [-10..-2], z in [-2..10]
  const wing2 = new THREE.Mesh(
    new THREE.BoxGeometry(8, 1, 12),
    new THREE.MeshBasicMaterial()
  );
  wing2.position.set(-6, 0.5, 4);

  // Top spire overhanging the concave (+X, +Z) courtyard at y = 6..10 (should NOT flatten ground under overhang!)
  const overhang = new THREE.Mesh(
    new THREE.BoxGeometry(8, 2, 8),
    new THREE.MeshBasicMaterial()
  );
  overhang.position.set(5, 8, 5);

  group.add(wing1, wing2, overhang);
  group.position.set(100, 200, -50);
  group.updateMatrixWorld(true);

  const fp = extractBottomFootprintMask(group, { x: 100, y: 200, z: -50 }, 0, 'l-shape');

  // Inside Wing 1 bottom (wx=105, wz=-56 -> lx=5, lz=-6): ground leveled flat to 200
  assert.equal(sampleElevationWithFoundations(105, -56, 220, [fp]), 200);
  // Inside Wing 2 bottom (wx=94, wz=-44 -> lx=-6, lz=6): ground leveled flat to 200
  assert.equal(sampleElevationWithFoundations(94, -44, 185, [fp]), 200);
  // Inside concave exterior cutout beneath high overhang (wx=107, wz=-43 -> lx=7, lz=7): NOT leveled to 200!
  const cutoutY = sampleElevationWithFoundations(107, -43, 220, [fp]);
  assert.ok(cutoutY > 205, `Concave exterior corner under overhang must stay near natural terrain, got ${cutoutY}`);
});

