import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MissionConfig, ScenarioDefinition, Vec2 } from '../sim/types';
import { sampleWindField } from '../sim/hydrology';

export interface WindVectorSystem {
  group: THREE.Group;
  update: (
    elapsed: number,
    dt: number,
    config: MissionConfig,
    scenario: ScenarioDefinition,
    usv: { x: number; z: number; headingRad: number },
    usvPath: Vec2[],
    floodRise: number,
    landslideSurgeIntensity: number,
    visible: boolean
  ) => void;
  setOnboardCameraMode: (onboard: boolean) => void;
  dispose: () => void;
}

// Zero-GC scratch matrices, vectors & colors for high-performance instanced arrow rendering
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _colOcean = new THREE.Color(0x38bdf8);
const _colAmber = new THREE.Color(0xfacc15);
const _colAlert = new THREE.Color(0xf97316);
const _colEmerald = new THREE.Color(0x10b981);

export function createWindVectorSystem(scenario: ScenarioDefinition): WindVectorSystem {
  const group = new THREE.Group();
  group.name = 'WindVectorSystemGroup';

  // 75 river/valley surface grid points + 24 USV path points = 99 composite arrows
  const riverPointsCount = 75;
  const pathPointsCount = 24;
  const totalArrows = riverPointsCount + pathPointsCount;

  // Composite arrow geometry (shaft cylinder + arrowhead cone)
  const shaftGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6);
  shaftGeo.rotateX(Math.PI / 2);
  shaftGeo.translate(0, 0, 0.6);

  const headGeo = new THREE.ConeGeometry(0.16, 0.45, 8);
  headGeo.rotateX(Math.PI / 2);
  headGeo.translate(0, 0, 1.4);

  const mergedGeo = mergeGeometries([shaftGeo, headGeo], false) ?? shaftGeo;

  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.5,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.82,
  });

  const instancedMesh = new THREE.InstancedMesh(mergedGeo, arrowMat, totalArrows);
  instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instancedMesh.frustumCulled = false;
  instancedMesh.castShadow = false;
  instancedMesh.receiveShadow = false;
  group.add(instancedMesh);

  // Precompute grid positions for the 75 valley surface arrows
  const gridCoords: { x: number; z: number; baseY: number; phase: number }[] = [];
  const halfW = scenario.riverHalfWidth;

  for (let i = 0; i < riverPointsCount; i++) {
    const row = Math.floor(i / 15);
    const col = i % 15;
    const x = -75 + col * 12 + (row % 2 === 0 ? 0 : 6);
    const z = (row - 2.5) * (halfW * 1.6);
    gridCoords.push({
      x,
      z,
      baseY: 1.2,
      phase: i * 0.37,
    });
  }

  // Precompute path slots for the 24 USV path follow arrows
  const pathSlots: { tOffset: number }[] = [];
  for (let i = 0; i < pathPointsCount; i++) {
    pathSlots.push({ tOffset: i / pathPointsCount });
  }

  let onboardMode = false;

  const update = (
    elapsed: number,
    _dt: number,
    config: MissionConfig,
    sc: ScenarioDefinition,
    usv: { x: number; z: number; headingRad: number },
    usvPath: Vec2[],
    floodRise: number,
    landslideSurgeIntensity: number,
    visible: boolean
  ) => {
    group.visible = visible && !onboardMode;
    if (!group.visible) return;

    let idx = 0;

    // 1. Update 75 Valley Surface Wind Arrows
    for (let i = 0; i < gridCoords.length; i++) {
      const pt = gridCoords[i];
      const advectX = pt.x + Math.sin(elapsed * 0.8 + pt.phase) * 1.5;
      const advectZ = pt.z + Math.cos(elapsed * 0.7 + pt.phase) * 1.2;
      const wind = sampleWindField(advectX, advectZ, config, sc, elapsed, landslideSurgeIntensity);

      _position.set(advectX, pt.baseY + floodRise + Math.sin(elapsed * 2.1 + pt.phase) * 0.2, advectZ);

      const speed = Math.max(0.2, wind.speedMps);
      const angle = Math.atan2(wind.vz, wind.vx);

      _quaternion.setFromAxisAngle(_up, -angle);
      const lenScale = Math.min(2.2, Math.max(0.6, speed * 0.32 * wind.gustFactor));
      _scale.set(1.0, 1.0, lenScale);

      _matrix.compose(_position, _quaternion, _scale);
      instancedMesh.setMatrixAt(idx, _matrix);

      const color =
        wind.turbulence > 0.65 || landslideSurgeIntensity > 0.3
          ? _colAlert
          : wind.gustFactor > 1.35
            ? _colAmber
            : _colOcean;
      instancedMesh.setColorAt(idx, color);
      idx++;
    }

    // 2. Update 24 USV Rescue Path Guidance Arrows
    if (usvPath.length >= 2) {
      const pathLen = usvPath.length;
      for (let i = 0; i < pathSlots.length; i++) {
        const slot = pathSlots[i];
        const t = (slot.tOffset + elapsed * 0.15) % 1.0;
        const segIdx = Math.min(pathLen - 2, Math.floor(t * (pathLen - 1)));
        const localT = t * (pathLen - 1) - segIdx;
        const p0 = usvPath[segIdx];
        const p1 = usvPath[Math.min(pathLen - 1, segIdx + 1)];

        const px = p0.x + (p1.x - p0.x) * localT;
        const pz = p0.z + (p1.z - p0.z) * localT;

        _position.set(px, 0.85 + floodRise, pz);
        const heading = Math.atan2(p1.z - p0.z, p1.x - p0.x);
        _quaternion.setFromAxisAngle(_up, -heading);
        _scale.set(0.85, 0.85, 1.4);

        _matrix.compose(_position, _quaternion, _scale);
        instancedMesh.setMatrixAt(idx, _matrix);
        instancedMesh.setColorAt(idx, _colEmerald);
        idx++;
      }
    } else {
      for (let i = idx; i < totalArrows; i++) {
        _position.set(usv.x + (i - idx) * 1.5 - 4, 1.0 + floodRise, usv.z + Math.sin(i) * 2);
        _quaternion.setFromAxisAngle(_up, -usv.headingRad);
        _scale.set(0.8, 0.8, 1.0);
        _matrix.compose(_position, _quaternion, _scale);
        instancedMesh.setMatrixAt(i, _matrix);
        instancedMesh.setColorAt(i, _colOcean);
      }
    }

    instancedMesh.instanceMatrix.needsUpdate = true;
    if (instancedMesh.instanceColor) {
      instancedMesh.instanceColor.needsUpdate = true;
    }
  };

  const setOnboardCameraMode = (onboard: boolean) => {
    onboardMode = onboard;
    group.visible = !onboard;
  };

  const dispose = () => {
    shaftGeo.dispose();
    headGeo.dispose();
    if (mergedGeo !== shaftGeo) mergedGeo.dispose();
    arrowMat.dispose();
    instancedMesh.dispose();
    group.clear();
  };

  return { group, update, setOnboardCameraMode, dispose };
}
