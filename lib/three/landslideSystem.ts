import * as THREE from 'three';
import {
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  upperRiverSurfaceY,
} from '../sim/hydrology';
import { LandslideState, ScenarioDefinition } from '../sim/types';
import {
  buildFluvialBoulderGeometry,
  buildGnarledTrunkGeometry,
  createBarkTexturePair,
  createRockTexture,
} from './natureSystem';

import { MOUNTAIN_LAKE_SURFACE_Y } from '../sim/hydrology';

export interface LandslideVisualSystem {
  group: THREE.Group;
  update: (
    landslide: LandslideState,
    elapsed: number,
    scenario: ScenarioDefinition,
    reservoirSurfaceY?: number
  ) => void;
  dispose: () => void;
}

// 3D tumbling mountain boulders, uprooted pine trunks, expanding dust/snow plume & downstream surge bore crest
export function createLandslideSystem(
  scenario: ScenarioDefinition,
  anisotropy = 4
): LandslideVisualSystem {
  const group = new THREE.Group();
  group.visible = false;

  const rockTex = createRockTexture(anisotropy);
  const pineBark = createBarkTexturePair('pine', anisotropy);

  const rockGeo = buildFluvialBoulderGeometry(771, 1, 0.25);
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex.map,
    normalMap: rockTex.normalMap,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.05,
  });

  const trunkGeo = buildGnarledTrunkGeometry(3.2, 0.24, 513, true);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: pineBark.map,
    normalMap: pineBark.normalMap,
    vertexColors: true,
    roughness: 0.86,
  });

  const dustGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xbcb3a4,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });

  const boulderCount = 24;
  const trunkCount = 6;
  const dustCount = 42;

  const boulderInst = new THREE.InstancedMesh(rockGeo, rockMat, boulderCount);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkCount);
  const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  boulderInst.castShadow = true;
  trunkInst.castShadow = true;
  boulderInst.frustumCulled = false;
  trunkInst.frustumCulled = false;
  dustInst.frustumCulled = false;

  group.add(boulderInst);
  group.add(trunkInst);
  group.add(dustInst);

  // Downstream flood bore foam wave crest rendered across the river channel when surgeWaveX is active
  const surgeGeo = new THREE.PlaneGeometry(8.5, scenario.riverHalfWidth * 2.2, 12, 16);
  surgeGeo.rotateX(-Math.PI / 2);
  const surgeMat = new THREE.MeshBasicMaterial({
    color: 0xd4eff7,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const surgeMesh = new THREE.Mesh(surgeGeo, surgeMat);
  surgeMesh.visible = false;
  surgeMesh.frustumCulled = false;
  group.add(surgeMesh);

  // Expanding reservoir splash ring where landslide crashes into reservoir water behind dam
  const splashRingGeo = new THREE.RingGeometry(10, 26, 32);
  splashRingGeo.rotateX(-Math.PI / 2);
  const splashRingMat = new THREE.MeshBasicMaterial({
    color: 0xe6f7ff,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const splashRingMesh = new THREE.Mesh(splashRingGeo, splashRingMat);
  splashRingMesh.visible = false;
  splashRingMesh.frustumCulled = false;
  group.add(splashRingMesh);

  // Deterministic per-particle trajectories
  const boulderSeeds = Array.from({ length: boulderCount }, (_, i) => ({
    offsetX: ((i * 7) % 13) - 6.0,
    offsetZ: (((i * 11) % 9) - 4.0) * 1.2,
    lead: (i % 6) * 0.055,
    scale: 0.65 + (i % 5) * 0.26,
    spinRate: 2.8 + (i % 4) * 1.1,
  }));

  const trunkSeeds = Array.from({ length: trunkCount }, (_, i) => ({
    offsetX: (i - 2.5) * 3.1,
    offsetZ: ((i % 3) - 1) * 2.2,
    lead: (i % 3) * 0.07,
    scale: 0.85 + (i % 3) * 0.16,
    yaw: i * 0.8,
  }));

  const dustSeeds = Array.from({ length: dustCount }, (_, i) => ({
    offsetX: ((i * 5) % 17) - 8.0,
    offsetZ: ((i * 13) % 15) - 7.0,
    lead: (i % 8) * 0.045,
    rise: 1.5 + (i % 6) * 1.35,
    scale: 1.8 + (i % 5) * 1.15,
  }));

  const dummy = new THREE.Object3D();

  return {
    group,
    update: (
      landslide: LandslideState,
      elapsed: number,
      curScenario: ScenarioDefinition,
      reservoirSurfaceY = MOUNTAIN_LAKE_SURFACE_Y
    ) => {
      const showSlide = landslide.active && landslide.phase === 'sliding';
      const showSurge =
        landslide.active && landslide.phase === 'impact_surge' && landslide.surgeWaveX !== null;

      group.visible = showSlide || showSurge;
      boulderInst.visible = showSlide;
      trunkInst.visible = showSlide;
      dustInst.visible = showSlide || (showSurge && landslide.surgeIntensity > 0.65);
      surgeMesh.visible = showSurge;
      splashRingMesh.visible = showSurge && landslide.surgeIntensity > 0.35;

      if (showSlide) {
        const ox = landslide.origin.x;
        const oz = landslide.origin.z;
        const tx = landslide.impactPoint.x;
        const tz = landslide.impactPoint.z;

        boulderSeeds.forEach((b, i) => {
          const pRaw = Math.max(0, Math.min(1, landslide.progress * 1.14 - b.lead));
          // Gravity-accelerated quadratic slope profile + terrain-following lateral convergence
          const p = pRaw * (0.28 + 0.72 * pRaw);
          const x = ox + (tx - ox) * p + b.offsetX * (1 - p * 0.35);
          const z = oz + (tz - oz) * p + b.offsetZ * (1 - p * 0.35);
          const groundY = Math.max(reservoirSurfaceY - 2, macroTerrainHeightAt(x, z, curScenario));
          const skipHop =
            p > 0.04 && p < 0.96
              ? Math.max(0, Math.sin(p * Math.PI * 6.0 + i * 1.7)) * (1 - p * 0.65) * 0.52
              : 0;
          dummy.position.set(x, groundY + skipHop + 0.32 * b.scale, z);
          dummy.rotation.set(
            p * 10.5 * b.spinRate * 0.3 + i,
            i * 0.7 + p * 3.2,
            p * 7.5 * b.spinRate * 0.25
          );
          dummy.scale.setScalar(b.scale);
          dummy.updateMatrix();
          boulderInst.setMatrixAt(i, dummy.matrix);
        });
        boulderInst.instanceMatrix.needsUpdate = true;

        trunkSeeds.forEach((tr, i) => {
          const pRaw = Math.max(0, Math.min(1, landslide.progress * 1.10 - tr.lead));
          const p = pRaw * (0.32 + 0.68 * pRaw);
          const x = ox + (tx - ox) * p + tr.offsetX * (1 - p * 0.25);
          const z = oz + (tz - oz) * p + tr.offsetZ * (1 - p * 0.25);
          const groundY = macroTerrainHeightAt(x, z, curScenario);
          dummy.position.set(x, Math.max(0.18, groundY) + 0.26 * tr.scale, z);
          dummy.rotation.set(
            0.35 + Math.sin(p * Math.PI * 4.0 + i) * 0.16,
            tr.yaw + p * 2.2,
            0.14
          );
          dummy.scale.setScalar(tr.scale);
          dummy.updateMatrix();
          trunkInst.setMatrixAt(i, dummy.matrix);
        });
        trunkInst.instanceMatrix.needsUpdate = true;
      }

      if (dustInst.visible) {
        const baseP = landslide.phase === 'sliding' ? landslide.progress : 1.0;
        const fade = landslide.phase === 'sliding' ? 0.36 : Math.max(0, (landslide.surgeIntensity - 0.72) * 1.1);
        dustMat.opacity = fade;
        const ox = landslide.origin.x;
        const oz = landslide.origin.z;
        const tx = landslide.impactPoint.x;
        const tz = landslide.impactPoint.z;

        dustSeeds.forEach((d, i) => {
          const p = Math.max(0, Math.min(1, baseP * 1.15 - d.lead));
          const spread = 1 + p * 1.45;
          const x = ox + (tx - ox) * p + d.offsetX * spread;
          const z = oz + (tz - oz) * p + d.offsetZ * spread;
          const groundY = Math.max(0, macroTerrainHeightAt(x, z, curScenario));
          dummy.position.set(x, groundY + d.rise * (0.4 + p * 0.9), z);
          dummy.rotation.set(i, elapsed * 0.4 + i, 0);
          dummy.scale.setScalar(d.scale * (0.55 + p * 1.15));
          dummy.updateMatrix();
          dustInst.setMatrixAt(i, dummy.matrix);
        });
        dustInst.instanceMatrix.needsUpdate = true;
      }

      if (showSurge && landslide.surgeWaveX !== null) {
        const sx = landslide.surgeWaveX;
        const cz = macroRiverCenterZ(sx, curScenario.id);
        const halfW = macroRiverHalfWidth(sx, curScenario);
        const waterSurfY = sx < -480 ? upperRiverSurfaceY(sx) : 0;
        surgeMesh.position.set(
          sx,
          waterSurfY + (landslide.floodWaterRiseM ?? 0) + 0.25 + landslide.surgeIntensity * 0.45,
          cz
        );
        surgeMesh.scale.set(1.2, 1, Math.max(0.75, (halfW * 2.05) / (scenario.riverHalfWidth * 2.2)));
        surgeMat.opacity = Math.min(0.68, 0.22 + landslide.surgeIntensity * 0.48);

        if (splashRingMesh.visible) {
          const expand = 1.0 + (1.0 - landslide.surgeIntensity) * 5.2;
          splashRingMesh.position.set(
            landslide.impactPoint.x,
            reservoirSurfaceY + 0.8 + landslide.surgeIntensity * 1.8,
            landslide.impactPoint.z
          );
          splashRingMesh.scale.setScalar(expand);
          splashRingMat.opacity = Math.max(0, (landslide.surgeIntensity - 0.35) * 1.05);
        }
      }
    },
    dispose: () => {
      rockGeo.dispose();
      rockMat.dispose();
      trunkGeo.dispose();
      trunkMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      surgeGeo.dispose();
      surgeMat.dispose();
      splashRingGeo.dispose();
      splashRingMat.dispose();
      rockTex.map.dispose();
      rockTex.normalMap.dispose();
      pineBark.map.dispose();
      pineBark.normalMap.dispose();
    },
  };
}
