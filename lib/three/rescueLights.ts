import * as THREE from 'three';
import { createRadialGlowTexture } from './models';

export interface RescueLightsSystem {
  update: (params: {
    elapsed: number;
    beaconBoost: number;
    droneWorldPos: THREE.Vector3;
    droneTargetPos: THREE.Vector3 | null;
    usvWorldPos: THREE.Vector3;
    usvHeadingRad: number;
    buoyPositions: THREE.Vector3[];
    stationBeaconPos: THREE.Vector3;
    isMissionActive: boolean;
  }) => void;
  dispose: () => void;
}

const _aimDir = new THREE.Vector3();
const _coneUp = new THREE.Vector3(0, -1, 0);
const _usvFwd = new THREE.Vector3();

/**
 * Adds atmospheric rescue illumination for dusk, fog, and storm presets:
 * - Drone gimbal searchlight beam & nadir glow
 * - USV bow headlight cone & mast strobe beacon
 * - Hydrographic buoy nautical beacons
 * - Rescue station tower beacon
 * Zero GC inside the render loop and zero shadow-map overhead.
 */
export function createRescueLightsSystem(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  buoyCount: number
): RescueLightsSystem {
  const group = new THREE.Group();
  group.name = 'RescueLightsSystem';
  scene.add(group);

  const glowTexCyan = createRadialGlowTexture('rgba(56,189,248,0.92)');
  const glowTexWarm = createRadialGlowTexture('rgba(255,232,175,0.95)');
  const glowTexAmber = createRadialGlowTexture('rgba(251,191,36,0.95)');

  // 1. Drone downward searchlight beam (cone apex at origin pointing -Y)
  const droneConeHeight = 36;
  const droneConeGeo = new THREE.ConeGeometry(8.5, droneConeHeight, 20, 1, true);
  droneConeGeo.translate(0, -droneConeHeight * 0.5, 0);
  const droneConeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const droneCone = new THREE.Mesh(droneConeGeo, droneConeMat);
  droneCone.renderOrder = 8;
  group.add(droneCone);

  const droneGroundGlowMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const droneGroundGlow = new THREE.Sprite(droneGroundGlowMat);
  droneGroundGlow.scale.set(16, 16, 1);
  group.add(droneGroundGlow);

  const dronePointLight = isSoftwareGl
    ? null
    : new THREE.PointLight(0xe0f2fe, 0, 58, 1.5);
  if (dronePointLight) group.add(dronePointLight);

  // 2. USV bow headlight cone + pulsing mast beacon sprite
  const usvConeLen = 24;
  const usvConeGeo = new THREE.ConeGeometry(5.2, usvConeLen, 16, 1, true);
  usvConeGeo.translate(0, -usvConeLen * 0.5, 0);
  const usvConeMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const usvCone = new THREE.Mesh(usvConeGeo, usvConeMat);
  usvCone.renderOrder = 8;
  group.add(usvCone);

  const usvBeaconMat = new THREE.SpriteMaterial({
    map: glowTexCyan,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const usvBeacon = new THREE.Sprite(usvBeaconMat);
  usvBeacon.scale.set(3.2, 3.2, 1);
  group.add(usvBeacon);

  const usvPointLight = isSoftwareGl
    ? null
    : new THREE.PointLight(0xfef3c7, 0, 42, 1.6);
  if (usvPointLight) group.add(usvPointLight);

  // 3. Confluence buoy nautical beacons
  const buoyBeaconMats: THREE.SpriteMaterial[] = [];
  const buoyBeacons: THREE.Sprite[] = [];
  for (let i = 0; i < buoyCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: i % 2 === 0 ? glowTexCyan : glowTexAmber,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(11, 11, 1);
    group.add(sp);
    buoyBeaconMats.push(mat);
    buoyBeacons.push(sp);
  }

  // 4. Rescue station tower beacon
  const stationBeaconMat = new THREE.SpriteMaterial({
    map: glowTexAmber,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const stationBeacon = new THREE.Sprite(stationBeaconMat);
  stationBeacon.scale.set(7.5, 7.5, 1);
  group.add(stationBeacon);

  return {
    update: ({
      elapsed,
      beaconBoost,
      droneWorldPos,
      droneTargetPos,
      usvWorldPos,
      usvHeadingRad,
      buoyPositions,
      stationBeaconPos,
      isMissionActive,
    }) => {
      // Normalized low-visibility factor: 0 in bright clear sky, 0.55-1.0 in fog/dusk/storm
      const lowVis = Math.max(0, Math.min(1, (beaconBoost - 1.0) / 1.6));

      // Drone searchlight aims straight down or slightly toward acquired target
      droneCone.position.set(droneWorldPos.x, droneWorldPos.y - 0.5, droneWorldPos.z);
      if (droneTargetPos && isMissionActive) {
        _aimDir.subVectors(droneTargetPos, droneWorldPos);
        if (_aimDir.lengthSq() > 1) {
          _aimDir.normalize();
          droneCone.quaternion.setFromUnitVectors(_coneUp, _aimDir);
        }
      } else {
        droneCone.quaternion.identity();
      }
      droneConeMat.opacity = lowVis * (isMissionActive ? 0.16 : 0.08);
      droneCone.visible = lowVis > 0.04;

      if (droneTargetPos && lowVis > 0.04) {
        droneGroundGlow.visible = true;
        droneGroundGlow.position.set(droneTargetPos.x, Math.max(0.35, droneTargetPos.y + 0.35), droneTargetPos.z);
        droneGroundGlowMat.opacity = lowVis * 0.42;
      } else {
        droneGroundGlow.visible = false;
      }

      if (dronePointLight) {
        dronePointLight.position.set(droneWorldPos.x, droneWorldPos.y - 1.6, droneWorldPos.z);
        dronePointLight.intensity = lowVis * (isMissionActive ? 14 : 7);
      }

      // USV forward bow spotlight (matches world-space heading used by onboard camera)
      const hx = Math.cos(usvHeadingRad);
      const hz = Math.sin(usvHeadingRad);
      usvCone.position.set(usvWorldPos.x + hx * 1.9, usvWorldPos.y + 0.9, usvWorldPos.z + hz * 1.9);
      _usvFwd.set(hx, -0.22, hz).normalize();
      usvCone.quaternion.setFromUnitVectors(_coneUp, _usvFwd);
      usvConeMat.opacity = lowVis * 0.18;
      usvCone.visible = lowVis > 0.04;

      const usvPulse = 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(elapsed * 4.2)), 4);
      usvBeacon.position.set(usvWorldPos.x - hx * 0.25, usvWorldPos.y + 2.45, usvWorldPos.z - hz * 0.25);
      usvBeaconMat.opacity = Math.min(0.95, (0.18 + lowVis * 0.72) * usvPulse);
      const usvScale = 2.6 + lowVis * 3.8 * usvPulse;
      usvBeacon.scale.set(usvScale, usvScale, 1);

      if (usvPointLight) {
        usvPointLight.position.set(usvWorldPos.x + hx * 3.6, usvWorldPos.y + 1.8, usvWorldPos.z + hz * 3.6);
        usvPointLight.intensity = lowVis * 16;
      }

      // Estuary hydrographic buoy double-pulse nautical beacons
      for (let i = 0; i < buoyBeacons.length && i < buoyPositions.length; i++) {
        const phase = elapsed * 2.2 + i * 1.9;
        const pulse = 0.4 + 0.6 * Math.pow(Math.max(0, Math.sin(phase)), 6);
        buoyBeacons[i].position.set(buoyPositions[i].x, buoyPositions[i].y + 8.6, buoyPositions[i].z);
        buoyBeaconMats[i].opacity = Math.min(0.98, (0.28 + lowVis * 0.68) * pulse);
        const s = 7 + lowVis * 14 * pulse;
        buoyBeacons[i].scale.set(s, s, 1);
      }

      // Rescue station tower warning beacon
      const stPulse = 0.45 + 0.55 * Math.pow(Math.max(0, Math.sin(elapsed * 2.6)), 3);
      stationBeacon.position.copy(stationBeaconPos);
      stationBeaconMat.opacity = Math.min(0.95, (0.22 + lowVis * 0.7) * stPulse);
      const stScale = 4.2 + lowVis * 8.5 * stPulse;
      stationBeacon.scale.set(stScale, stScale, 1);
    },
    dispose: () => {
      scene.remove(group);
      droneConeGeo.dispose();
      droneConeMat.dispose();
      droneGroundGlowMat.dispose();
      usvConeGeo.dispose();
      usvConeMat.dispose();
      usvBeaconMat.dispose();
      for (const m of buoyBeaconMats) m.dispose();
      stationBeaconMat.dispose();
      glowTexCyan.dispose();
      glowTexWarm.dispose();
      glowTexAmber.dispose();
    },
  };
}
