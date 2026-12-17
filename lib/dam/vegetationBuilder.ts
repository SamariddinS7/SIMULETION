import * as THREE from 'three';
import { getCanyonElevation } from './terrainBuilder';

export interface VegetationSystem {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Procedural alpine conifer trees, deciduous groves, and canyon boulders
 * positioned realistically across the mountain ridges, canyon rims, and shorelines.
 * Uses Three.js InstancedMesh with per-instance scale and color variation for 60fps performance.
 */
export function buildVegetationSystem(): VegetationSystem {
  const group = new THREE.Group();
  group.name = 'VegetationAndBoulders';

  // 1. Alpine Conifer Trees (Pine / Fir)
  // Multi-tier procedural conifer: cone foliage layers + trunk
  const coniferCount = 380;
  const coniferGeo = new THREE.ConeGeometry(3.6, 9.5, 7);
  coniferGeo.translate(0, 4.75, 0); // Pivot at base

  const coniferMat = new THREE.MeshStandardMaterial({
    color: 0x2d5a27,
    roughness: 0.85,
    metalness: 0.02,
    flatShading: true,
  });

  const coniferMesh = new THREE.InstancedMesh(coniferGeo, coniferMat, coniferCount);
  coniferMesh.castShadow = true;
  coniferMesh.receiveShadow = true;

  // 2. Deciduous Broadleaf Trees
  const deciduousCount = 280;
  const deciduousGeo = new THREE.DodecahedronGeometry(4.2, 1);
  deciduousGeo.translate(0, 5.0, 0);

  const deciduousMat = new THREE.MeshStandardMaterial({
    color: 0x4d7c1b,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });

  const deciduousMesh = new THREE.InstancedMesh(deciduousGeo, deciduousMat, deciduousCount);
  deciduousMesh.castShadow = true;
  deciduousMesh.receiveShadow = true;

  // 3. Canyon Rim & Shoreline Boulders
  const boulderCount = 140;
  const boulderGeo = new THREE.DodecahedronGeometry(1.6, 1);
  boulderGeo.scale(1.4, 0.65, 1.2); // Naturally flattened grounded scree

  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0x6e5c4a,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });

  const boulderMesh = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
  boulderMesh.castShadow = true;
  boulderMesh.receiveShadow = true;

  // Placement algorithm
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Populate Conifers
  let cIdx = 0;
  let attempts = 0;
  while (cIdx < coniferCount && attempts < 3000) {
    attempts++;
    const x = (Math.random() - 0.5) * 420.0;
    const z = (Math.random() - 0.5) * 660.0;
    const absX = Math.abs(x);

    // Skip the central riverbed & spillway chute area
    if (absX < 32.0 && z > -25.0) continue;
    // Skip inside the reservoir lake water area
    if (absX < 75.0 && z < -15.0 && z > -320.0) continue;
    // Skip directly on the dam crest roadway and wings
    if (absX < 92.0 && Math.abs(z) < 25.0) continue;

    const y = getCanyonElevation(x, z);
    // Prefer higher slopes, ridges, and canyon rims
    if (y < 24.0 && z > 0) continue;

    const scale = 0.85 + Math.random() * 0.65;
    dummy.position.set(x, y - 0.2, z);
    dummy.scale.set(scale, scale * (0.95 + Math.random() * 0.35), scale);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.rotation.z = (Math.random() - 0.5) * 0.12; // slight hillside lean
    dummy.updateMatrix();

    coniferMesh.setMatrixAt(cIdx, dummy.matrix);

    // Natural color variation: deep emerald to pine olive
    const pineHues = [0x22491e, 0x2d5a27, 0x366a2f, 0x1f3f1b, 0x275223];
    color.setHex(pineHues[cIdx % pineHues.length]);
    coniferMesh.setColorAt(cIdx, color);

    cIdx++;
  }

  // Populate Deciduous Trees
  let dIdx = 0;
  attempts = 0;
  while (dIdx < deciduousCount && attempts < 3000) {
    attempts++;
    const x = (Math.random() - 0.5) * 440.0;
    const z = (Math.random() - 0.5) * 660.0;
    const absX = Math.abs(x);

    if (absX < 34.0 && z > -25.0) continue;
    if (absX < 78.0 && z < -15.0 && z > -320.0) continue;
    if (absX < 92.0 && Math.abs(z) < 25.0) continue;

    const y = getCanyonElevation(x, z);
    if (y < 22.0 && z > 0) continue;

    const scale = 0.85 + Math.random() * 0.6;
    dummy.position.set(x, y - 0.2, z);
    dummy.scale.set(scale, scale * 0.95, scale);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    dummy.updateMatrix();

    deciduousMesh.setMatrixAt(dIdx, dummy.matrix);

    const deciduousHues = [0x4d7c1b, 0x598c21, 0x3e6815, 0x669c27, 0x487319];
    color.setHex(deciduousHues[dIdx % deciduousHues.length]);
    deciduousMesh.setColorAt(dIdx, color);

    dIdx++;
  }

  // Populate Boulders along shoreline and canyon edges
  let bIdx = 0;
  attempts = 0;
  while (bIdx < boulderCount && attempts < 2500) {
    attempts++;
    // Avoid dam structure
    const z = (Math.random() - 0.5) * 580.0;
    if (Math.abs(z) < 32.0) continue;

    const side = Math.random() > 0.5 ? 1 : -1;
    const x = side * (28.0 + Math.random() * 70.0);

    const y = getCanyonElevation(x, z);

    const scale = 0.7 + Math.random() * 0.8;
    dummy.position.set(x, y - 0.3, z);
    dummy.scale.set(scale * 1.3, scale * 0.7, scale * 1.1);
    dummy.rotation.set(
      Math.random() * 0.3,
      Math.random() * Math.PI,
      Math.random() * 0.3
    );
    dummy.updateMatrix();

    boulderMesh.setMatrixAt(bIdx, dummy.matrix);

    const rockHues = [0x6b5b4c, 0x7a6955, 0x54575c, 0x85735f];
    color.setHex(rockHues[bIdx % rockHues.length]);
    boulderMesh.setColorAt(bIdx, color);

    bIdx++;
  }

  coniferMesh.computeBoundingSphere();
  deciduousMesh.computeBoundingSphere();
  boulderMesh.computeBoundingSphere();

  if (coniferMesh.instanceColor) coniferMesh.instanceColor.needsUpdate = true;
  if (deciduousMesh.instanceColor) deciduousMesh.instanceColor.needsUpdate = true;
  if (boulderMesh.instanceColor) boulderMesh.instanceColor.needsUpdate = true;

  group.add(coniferMesh);
  group.add(deciduousMesh);
  group.add(boulderMesh);

  return {
    group,
    dispose: () => {
      coniferGeo.dispose();
      coniferMat.dispose();
      deciduousGeo.dispose();
      deciduousMat.dispose();
      boulderGeo.dispose();
      boulderMat.dispose();
    },
  };
}
