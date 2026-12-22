/**
 * Three.js Renderer wrapper for the real-time SDF Voxel Cave formation,
 * 6-DOF Jolt debris InstancedMesh pool, and SoftBody Verlet rescue banner mesh.
 */
import * as THREE from 'three';
import {
  carveVoxelSphere,
  createVoxelCaveVolume,
  extractOptimizedVoxelMesh,
  getVoxelCaveStats,
  VoxelCaveStats,
  VoxelCaveVolume,
} from '../sim/voxelCaves';
import { createStratifiedCaveRockPbr } from './proceduralMaterials';
import { PhysicsWorldState } from '../sim/physicsWorld';
import { ScenarioDefinition } from '../sim/types';

export interface VoxelCaveVisualSystem {
  group: THREE.Group;
  volume: VoxelCaveVolume;
  getStats: () => VoxelCaveStats;
  carveAt: (x: number, y: number, z: number, radiusM: number) => number;
  syncPhysicsVisuals: (world: PhysicsWorldState) => void;
  update: (elapsed: number, nightLightFactor?: number) => void;
  dispose: () => void;
}

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scale = new THREE.Vector3();

export function createVoxelCaveVisualSystem(
  scenario: ScenarioDefinition,
  physicsWorld: PhysicsWorldState,
  anisotropy = 4,
  isSoftwareGl = false
): VoxelCaveVisualSystem {
  const group = new THREE.Group();
  group.name = 'VoxelCaveAndPhysicsSystem';

  // 1. Stratified Cave Rock PBR Material (Material Maker inspired)
  const cavePbr = createStratifiedCaveRockPbr(isSoftwareGl ? 128 : 256, anisotropy, 712);
  const caveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cavePbr.map,
    normalMap: cavePbr.normalMap,
    roughnessMap: cavePbr.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const volume = createVoxelCaveVolume(scenario, isSoftwareGl ? 22 : 28, isSoftwareGl ? 14 : 18, isSoftwareGl ? 18 : 24, isSoftwareGl ? 3.2 : 2.6);
  let lastMeshData = extractOptimizedVoxelMesh(volume);

  const buildCaveGeo = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(lastMeshData.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(lastMeshData.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(lastMeshData.uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(lastMeshData.indices, 1));
    geo.computeBoundingSphere();
    return geo;
  };

  let caveGeo = buildCaveGeo();
  const caveMesh = new THREE.Mesh(caveGeo, caveMat);
  caveMesh.name = 'VoxelCaveMassif';
  caveMesh.castShadow = !isSoftwareGl;
  caveMesh.receiveShadow = true;
  group.add(caveMesh);

  // Subtle amber safety lantern inside the cavern arch for dramatic depth readability
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffd18a,
    emissive: 0xff922b,
    emissiveIntensity: 1.6,
    roughness: 0.25,
  });
  const lanternPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 4.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.6 })
  );
  lanternPost.position.set(volume.centerX, volume.originY + 2.8, volume.centerZ);
  const lanternBulb = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), lanternMat);
  lanternBulb.position.set(volume.centerX, volume.originY + 5.1, volume.centerZ);
  group.add(lanternPost, lanternBulb);

  const caveLight = isSoftwareGl
    ? null
    : new THREE.PointLight(0xffa94d, 48, 52, 1.8);
  if (caveLight) {
    caveLight.position.set(volume.centerX, volume.originY + 6.5, volume.centerZ);
    group.add(caveLight);
  }

  // 2. InstancedMesh for up to 240 Jolt 6-DOF dynamic debris boulders
  const debrisGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Subtle organic facet perturbation
  const dPos = debrisGeo.attributes.position;
  for (let i = 0; i < dPos.count; i++) {
    const px = dPos.getX(i);
    const py = dPos.getY(i);
    const pz = dPos.getZ(i);
    const wob = 0.86 + 0.26 * (Math.sin(px * 3.1 + py * 2.4 + pz * 4.2) * 0.5 + 0.5);
    dPos.setXYZ(i, px * wob, py * wob * 0.88, pz * wob);
  }
  debrisGeo.computeVertexNormals();

  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cavePbr.map,
    normalMap: cavePbr.normalMap,
    roughness: 0.86,
    metalness: 0.08,
  });
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, physicsWorld.maxBodies);
  debrisInst.name = 'JoltDynamicDebrisInstanced';
  debrisInst.castShadow = !isSoftwareGl;
  debrisInst.receiveShadow = true;
  debrisInst.frustumCulled = false;
  debrisInst.count = 0;
  group.add(debrisInst);

  // 3. SoftBody Verlet wind banner meshes anchored near cave portal & hilltop ridge
  const softBodyMeshes: Array<{ geo: THREE.BufferGeometry; mesh: THREE.Mesh }> = [];
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.15,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.4,
    metalness: 0.75,
  });

  for (const sb of physicsWorld.softBodies) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9.5, 8), mastMat);
    mast.position.set(sb.anchorX, sb.anchorY - 4.75, sb.anchorZ);
    group.add(mast);

    const sGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(sb.cols * sb.rows * 3);
    sPos.set(sb.pos);
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    const indices: number[] = [];
    for (let r = 0; r < sb.rows - 1; r++) {
      for (let c = 0; c < sb.cols - 1; c++) {
        const a = r * sb.cols + c;
        const b = a + 1;
        const d = a + sb.cols;
        const e = d + 1;
        indices.push(a, b, e, a, e, d);
      }
    }
    sGeo.setIndex(indices);
    sGeo.computeVertexNormals();
    const sMesh = new THREE.Mesh(sGeo, bannerMat);
    sMesh.frustumCulled = false;
    group.add(sMesh);
    softBodyMeshes.push({ geo: sGeo, mesh: sMesh });
  }

  const rebuildCaveGeometry = () => {
    lastMeshData = extractOptimizedVoxelMesh(volume);
    const nextGeo = buildCaveGeo();
    caveMesh.geometry = nextGeo;
    caveGeo.dispose();
    caveGeo = nextGeo;
  };

  let softBodyTick = 0;
  return {
    group,
    volume,
    getStats: () => getVoxelCaveStats(volume, lastMeshData),
    carveAt: (x: number, y: number, z: number, radiusM: number) => {
      const removed = carveVoxelSphere(volume, x, y, z, radiusM);
      if (volume.dirty) {
        rebuildCaveGeometry();
      }
      return removed;
    },
    syncPhysicsVisuals: (world: PhysicsWorldState) => {
      let count = 0;
      for (let i = 0; i < world.bodies.length; i++) {
        const b = world.bodies[i];
        if (!b.active) continue;
        _pos.set(b.x, b.y, b.z);
        _euler.set(b.rotX, b.rotY, b.rotZ);
        _quat.setFromEuler(_euler);
        _scale.set(b.scaleX, b.scaleY, b.scaleZ);
        _mat4.compose(_pos, _quat, _scale);
        debrisInst.setMatrixAt(count, _mat4);
        count++;
      }
      debrisInst.count = count;
      if (count > 0) {
        debrisInst.instanceMatrix.needsUpdate = true;
      }

      for (let i = 0; i < softBodyMeshes.length; i++) {
        const sb = world.softBodies[i];
        if (!sb) continue;
        const posAttr = softBodyMeshes[i].geo.attributes.position as THREE.BufferAttribute;
        (posAttr.array as Float32Array).set(sb.pos);
        posAttr.needsUpdate = true;
        if (softBodyTick % 2 === 0 || !isSoftwareGl) {
          softBodyMeshes[i].geo.computeVertexNormals();
        }
      }
      softBodyTick++;
    },
    update: (elapsed: number, nightLightFactor = 0.0) => {
      const pulse = 1.0 + 0.16 * Math.sin(elapsed * 4.2);
      lanternMat.emissiveIntensity = (1.1 + nightLightFactor * 1.9) * pulse;
      if (caveLight) {
        caveLight.intensity = (24 + nightLightFactor * 52) * pulse;
      }
    },
    dispose: () => {
      caveGeo.dispose();
      caveMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      lanternMat.dispose();
      bannerMat.dispose();
      mastMat.dispose();
      cavePbr.dispose();
      for (const sm of softBodyMeshes) {
        sm.geo.dispose();
      }
    },
  };
}
