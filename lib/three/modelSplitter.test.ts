import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { validateGltfBinary } from '@/lib/models/gltfValidation';
import { loadGltfFromArrayBuffer } from './gltfLoader';
import { splitGltfModelIntoTwoParts } from './modelSplitter';

if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    error: Error | null = null;
    onload: (() => void) | null = null;
    onloadend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsArrayBuffer(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.error = err instanceof Error ? err : new Error(String(err));
          this.onerror?.();
          this.onloadend?.();
        });
    }
    readAsDataURL(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.error = err instanceof Error ? err : new Error(String(err));
          this.onerror?.();
          this.onloadend?.();
        });
    }
  }
  (globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;
}

async function exportSceneToGlb(scene: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, { binary: true });
  assert.ok(result instanceof ArrayBuffer, 'Expected binary GLB ArrayBuffer');
  return result;
}

test('splitGltfModelIntoTwoParts separates combined tower + drone GLB into two normalized GLB models', async () => {
  const combined = new THREE.Group();

  // Tall grounded communications tower at x = -4, y = 0..10
  const towerGeo = new THREE.BoxGeometry(1.4, 10.0, 1.4);
  towerGeo.translate(-4, 5.0, 0);
  const towerMesh = new THREE.Mesh(
    towerGeo,
    new THREE.MeshStandardMaterial({ color: 0x94a3b8 })
  );
  combined.add(towerMesh);

  // Antenna dish on tower
  const dishGeo = new THREE.CylinderGeometry(0.9, 0.9, 0.3, 12);
  dishGeo.rotateZ(Math.PI / 2);
  dishGeo.translate(-3.1, 8.8, 0);
  combined.add(new THREE.Mesh(dishGeo, new THREE.MeshStandardMaterial({ color: 0xe2e8f0 })));

  // Hovering quad-arm drone body at x = +4, y = 5..5.5 + 4 detached rotors
  const droneBodyGeo = new THREE.BoxGeometry(2.6, 0.45, 2.6);
  droneBodyGeo.translate(4, 5.2, 0);
  combined.add(
    new THREE.Mesh(droneBodyGeo, new THREE.MeshStandardMaterial({ color: 0x06b6d4 }))
  );

  const rotorOffsets = [
    [5.2, 5.55, 1.2],
    [5.2, 5.55, -1.2],
    [2.8, 5.55, 1.2],
    [2.8, 5.55, -1.2],
  ];
  for (const [rx, ry, rz] of rotorOffsets) {
    const rGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.08, 10);
    rGeo.translate(rx, ry, rz);
    combined.add(new THREE.Mesh(rGeo, new THREE.MeshStandardMaterial({ color: 0xf59e0b })));
  }

  const glbBuffer = await exportSceneToGlb(combined);
  const split = await splitGltfModelIntoTwoParts(glbBuffer, {
    axisMode: 'auto',
    baseName: 'hitem3d_new',
  });

  assert.equal(split.strategyUsed, 'connected_components');
  assert.ok(split.componentCount >= 2);
  assert.equal(split.parts.length, 2);

  const [dronePart, towerPart] = split.parts;
  assert.equal(dronePart.summary.suggestedRole, 'drone');
  assert.equal(towerPart.summary.suggestedRole, 'tower');

  // Verify both outputs are valid standalone binary GLBs and reload cleanly
  assert.deepEqual(validateGltfBinary(dronePart.glbBuffer, 'dron.glb'), {
    valid: true,
    format: 'glb',
  });
  assert.deepEqual(validateGltfBinary(towerPart.glbBuffer, 'aloqa_minorasi.glb'), {
    valid: true,
    format: 'glb',
  });

  const reloadedDrone = await loadGltfFromArrayBuffer(dronePart.glbBuffer);
  const reloadedTower = await loadGltfFromArrayBuffer(towerPart.glbBuffer);

  const droneBox = new THREE.Box3().setFromObject(reloadedDrone);
  const towerBox = new THREE.Box3().setFromObject(reloadedTower);

  // Both normalized around XZ=0 with base flush at minY=0
  assert.ok(Math.abs(droneBox.min.y) < 0.02);
  assert.ok(Math.abs(towerBox.min.y) < 0.02);

  const towerSize = towerBox.getSize(new THREE.Vector3());
  const droneSize = droneBox.getSize(new THREE.Vector3());
  assert.ok(towerSize.y > 9.0, `Expected tall tower height, got ${towerSize.y}`);
  assert.ok(droneSize.y < 1.2, `Expected flat drone height, got ${droneSize.y}`);
  assert.equal(
    dronePart.summary.triangleCount + towerPart.summary.triangleCount,
    split.totalTriangles
  );
});

test('splitGltfModelIntoTwoParts handles single merged geometry via valley or explicit axis cut', async () => {
  const towerGeo = new THREE.BoxGeometry(1.5, 9.0, 1.5).toNonIndexed();
  towerGeo.translate(-3.5, 4.5, 0);

  const droneGeo = new THREE.BoxGeometry(2.8, 0.5, 2.8).toNonIndexed();
  droneGeo.translate(3.5, 6.0, 0);

  // Merge into a single mesh with a tiny connecting bridge so connected components = 1
  const bridgeGeo = new THREE.BoxGeometry(5.0, 0.05, 0.05).toNonIndexed();
  bridgeGeo.translate(0, 4.0, 0);

  const merged = BufferGeometryUtils.mergeGeometries([towerGeo, droneGeo, bridgeGeo], false);
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xffffff }));
  const group = new THREE.Group();
  group.add(mesh);

  const glbBuffer = await exportSceneToGlb(group);

  const autoCut = await splitGltfModelIntoTwoParts(glbBuffer, {
    axisMode: 'x',
    splitRatio: 0.5,
    baseName: 'hitem3d_new',
  });

  assert.equal(autoCut.strategyUsed, 'axis_cut');
  assert.equal(autoCut.axisUsed, 'x');
  assert.equal(autoCut.parts[0].summary.suggestedRole, 'drone');
  assert.equal(autoCut.parts[1].summary.suggestedRole, 'tower');
  assert.deepEqual(validateGltfBinary(autoCut.parts[0].glbBuffer, 'dron.glb'), {
    valid: true,
    format: 'glb',
  });
  assert.deepEqual(validateGltfBinary(autoCut.parts[1].glbBuffer, 'minora.glb'), {
    valid: true,
    format: 'glb',
  });
});
