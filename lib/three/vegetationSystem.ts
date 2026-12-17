import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sampleTerrainBilinear } from '../terrain/generator';
import { createMulberry32 } from '../terrain/noise';
import { QUALITY_SPECS, TerrainData, TerrainParams } from '../terrain/types';
import { SCENE_SCALE } from './terrainMesh';

/**
 * Builds a composite 4-part alpine conifer tree geometry (trunk + 3 stacked foliage tiers)
 * pivoted at bottom-center (y = 0) so every tree rests flush on the terrain surface.
 */
function buildCompositeConiferGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const paint = (geo: THREE.BufferGeometry, hex: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 3);
    const c = new THREE.Color(hex);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };

  // 1. Trunk
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 1.3, 5);
  trunk.translate(0, 0.65, 0);
  parts.push(paint(trunk, 0x3b291d));

  // 2. Lower canopy tier
  const tier1 = new THREE.ConeGeometry(1.15, 2.0, 6);
  tier1.translate(0, 1.85, 0);
  parts.push(paint(tier1, 0x193718));

  // 3. Middle canopy tier
  const tier2 = new THREE.ConeGeometry(0.88, 1.85, 6);
  tier2.rotateY(0.5);
  tier2.translate(0, 2.9, 0);
  parts.push(paint(tier2, 0x20451e));

  // 4. Upper crown tier
  const tier3 = new THREE.ConeGeometry(0.56, 1.5, 6);
  tier3.rotateY(1.0);
  tier3.translate(0, 3.9, 0);
  parts.push(paint(tier3, 0x2a5625));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

export interface VegetationHandle {
  mesh: THREE.InstancedMesh;
  rebuild: (data: TerrainData, params: TerrainParams) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function buildVegetationSystem(
  data: TerrainData,
  params: TerrainParams
): VegetationHandle {
  const geometry = buildCompositeConiferGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });

  const maxCount = QUALITY_SPECS.ultra.vegetationCount;
  const mesh = new THREE.InstancedMesh(geometry, material, maxCount);
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const populate = (src: TerrainData, p: TerrainParams) => {
    const targetCount = QUALITY_SPECS[p.quality]?.vegetationCount ?? 3600;
    const rng = createMulberry32(p.seed + 5501);
    let placed = 0;
    let attempts = 0;
    const maxAttempts = targetCount * 9;

    while (placed < targetCount && attempts < maxAttempts) {
      attempts++;
      const xM = (rng() - 0.5) * (src.widthM - 220);
      const zM = (rng() - 0.5) * (src.depthM - 220);
      const sample = sampleTerrainBilinear(src, xM, zM);

      // Foothill & subalpine forest belt: above beach, below alpine rockline, clear of river corridor
      if (
        sample.elevationM < p.seaLevelM + 22 ||
        sample.elevationM > 1360 ||
        sample.slopeDeg > 33 ||
        sample.flowAccum > 0.25
      ) {
        continue;
      }

      // Fade tree density naturally near treeline
      const treelineT = Math.max(0, (sample.elevationM - 920) / 440);
      if (rng() < treelineT * 0.82) continue;

      const s = (0.44 + rng() * 0.46) * (1.08 - treelineT * 0.32);
      dummy.position.set(
        xM * SCENE_SCALE,
        sample.elevationM * SCENE_SCALE - 0.08,
        zM * SCENE_SCALE
      );
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.9 + rng() * 0.25), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);

      // Natural forest tint variation
      const hueShift = (rng() - 0.5) * 0.04;
      const lightShift = 0.84 + rng() * 0.34;
      color.setRGB(lightShift * (0.92 + hueShift), lightShift, lightShift * (0.9 - hueShift));
      mesh.setColorAt(placed, color);
      placed++;
    }

    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  populate(data, params);
  mesh.visible = params.showVegetation;

  return {
    mesh,
    rebuild: (nextData: TerrainData, nextParams: TerrainParams) => {
      populate(nextData, nextParams);
      mesh.visible = nextParams.showVegetation;
    },
    setVisible: (visible: boolean) => {
      mesh.visible = visible;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
