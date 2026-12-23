import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeightAt, macroRiverHalfWidth, riverCenterZ } from '../sim/hydrology';
import { Obstacle, ScenarioDefinition } from '../sim/types';
import type { PbrMaterialSuite } from './pbrMaterials';
import {
  buildFluvialBoulderGeometry,
  buildGnarledTrunkGeometry,
  createBarkTexturePair,
  createRockTexture,
} from './natureSystem';

let cachedObstacleAssets: {
  oakBark: ReturnType<typeof createBarkTexturePair>;
  pineBark: ReturnType<typeof createBarkTexturePair>;
  rockTex: ReturnType<typeof createRockTexture>;
} | null = null;

function getObstacleAssets() {
  if (!cachedObstacleAssets) {
    cachedObstacleAssets = {
      oakBark: createBarkTexturePair('oak', 4),
      pineBark: createBarkTexturePair('pine', 4),
      rockTex: createRockTexture(4),
    };
  }
  return cachedObstacleAssets;
}

// Procedural tileable water ripple bump CanvasTexture (zero external 404s)
export function createWaterBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const val =
        0.5 +
        0.2 * Math.sin(u * 5 + Math.cos(v * 3)) +
        0.15 * Math.cos(v * 7 - Math.sin(u * 4)) +
        0.1 * Math.sin((u + v) * 9);
      const byte = Math.max(0, Math.min(255, Math.floor(val * 255)));
      const idx = (y * size + x) * 4;
      img.data[idx] = byte;
      img.data[idx + 1] = byte;
      img.data[idx + 2] = byte;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 7);
  return tex;
}

// Procedural terrain soil/grass micro-relief CanvasTexture
export function createTerrainDetailTexture(baseHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3000; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * size;
    const py = Math.abs(y) * size;
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(255,255,255,0.06)'
        : i % 3 === 1
          ? 'rgba(0,0,0,0.09)'
          : 'rgba(130,150,110,0.05)';
    ctx.fillRect(px, py, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  return tex;
}

// Procedural atmospheric twilight sky dome gradient
export function buildSkyDome(): {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#091526');
  grad.addColorStop(0.38, '#132840');
  grad.addColorStop(0.55, '#1e3a52');
  grad.addColorStop(0.68, '#294860');
  grad.addColorStop(1.0, '#162536');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(185, 24, 16);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, texture };
}

// Soft radial contact shadow / buoyancy disc texture
export function createRadialGlowTexture(colorStr: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, colorStr);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface DroneRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  customDroneSlot: THREE.Group;
  rotors: THREE.Mesh[];
  gimbalHead: THREE.Group;
}

// Composite 12-part procedural SAR quadcopter drone
export function buildDroneModel(): DroneRig {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'DefaultProceduralDroneBody';
  group.add(bodyGroup);

  const customDroneSlot = new THREE.Group();
  customDroneSlot.name = 'CustomReplacementDroneSlot';
  customDroneSlot.visible = false;
  group.add(customDroneSlot);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.62,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.28,
    metalness: 0.18,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.88,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
    metalness: 0.35,
    transparent: true,
    opacity: 0.85,
  });

  // 1. Primary sculpted fuselage (ExtrudeGeometry with bevel)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.58, -0.26);
  hullShape.lineTo(0.65, -0.18);
  hullShape.lineTo(0.84, 0);
  hullShape.lineTo(0.65, 0.18);
  hullShape.lineTo(-0.58, 0.26);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.center();
  const hull = new THREE.Mesh(hullGeo, bodyMat);
  hull.castShadow = true;
  bodyGroup.add(hull);

  // 2. Top GNSS/Avionics canopy + RTK mast puck
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.36, 0.14, 12),
    accentMat
  );
  canopy.position.set(0.05, 0.18, 0);
  bodyGroup.add(canopy);

  const rtkPuck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12),
    metalMat
  );
  rtkPuck.position.set(-0.22, 0.24, 0);
  bodyGroup.add(rtkPuck);

  // 3. Underslung LiPo battery module
  const battery = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.16, 0.34),
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.65,
      metalness: 0.25,
    })
  );
  battery.position.set(-0.08, -0.18, 0);
  bodyGroup.add(battery);

  // 4. 4 radial motor arms + motor bells + LED tips + spinning rotors
  const rotors: THREE.Mesh[] = [];
  const armAngles = [
    Math.PI * 0.25,
    Math.PI * 0.75,
    -Math.PI * 0.25,
    -Math.PI * 0.75,
  ];
  const armGeo = new THREE.CylinderGeometry(0.048, 0.058, 1.22, 8);
  const bellGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.15, 12);
  const bladeGeo = new THREE.BoxGeometry(1.02, 0.018, 0.09);

  armAngles.forEach((ang, idx) => {
    const cx = Math.cos(ang) * 0.88;
    const cz = Math.sin(ang) * 0.88;

    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.position.set(cx * 0.55, 0.04, cz * 0.55);
    arm.rotation.z = Math.PI / 2;
    arm.rotation.y = -ang;
    bodyGroup.add(arm);

    const bell = new THREE.Mesh(bellGeo, metalMat);
    bell.position.set(cx, 0.11, cz);
    bodyGroup.add(bell);

    const tipLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 8),
      new THREE.MeshBasicMaterial({
        color: idx < 2 ? 0x22d3ee : 0xf59e0b,
      })
    );
    tipLed.position.set(cx, 0.02, cz);
    bodyGroup.add(tipLed);

    const blade = new THREE.Mesh(bladeGeo, rotorMat);
    blade.position.set(cx, 0.21, cz);
    bodyGroup.add(blade);
    rotors.push(blade);
  });

  // 5. Carbon landing skids + vertical struts
  const skidGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.2, 8);
  skidGeo.rotateZ(Math.PI / 2);
  const strutGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.28, 6);
  [-0.38, 0.38].forEach((zOff) => {
    const skid = new THREE.Mesh(skidGeo, metalMat);
    skid.position.set(0, -0.34, zOff);
    bodyGroup.add(skid);
    [-0.25, 0.25].forEach((xOff) => {
      const strut = new THREE.Mesh(strutGeo, bodyMat);
      strut.position.set(xOff, -0.2, zOff * 0.82);
      strut.rotation.x = zOff > 0 ? -0.35 : 0.35;
      bodyGroup.add(strut);
    });
  });

  // 6. Optical-Thermal Gimbal Turret
  const gimbalHead = new THREE.Group();
  gimbalHead.position.set(0.36, -0.22, 0);
  const turretBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 14, 12),
    bodyMat
  );
  gimbalHead.add(turretBall);
  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.085, 0.13, 12),
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      roughness: 0.1,
      metalness: 0.85,
      emissive: 0x083344,
    })
  );
  lens.rotation.z = Math.PI / 2;
  lens.position.set(0.13, 0, 0);
  gimbalHead.add(lens);
  bodyGroup.add(gimbalHead);

  return { group, bodyGroup, customDroneSlot, rotors, gimbalHead };
}

export interface UsvRig {
  group: THREE.Group;
  hullGroup: THREE.Group;
  customUsvSlot: THREE.Group;
  radarBar: THREE.Mesh;
  wakeMesh: THREE.Mesh;
}

// Composite 12-part procedural autonomous rescue USV catamaran
export function buildUsvModel(): UsvRig {
  const group = new THREE.Group();
  const hullGroup = new THREE.Group();
  hullGroup.name = 'DefaultProceduralUsvHull';
  group.add(hullGroup);

  const customUsvSlot = new THREE.Group();
  customUsvSlot.name = 'CustomReplacementUsvSlot';
  customUsvSlot.visible = false;
  group.add(customUsvSlot);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15, // Professional HITAM 3D Rescue USV Yellow
    roughness: 0.28,
    metalness: 0.25,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.68,
    metalness: 0.45,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.85,
  });
  const buoyMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.4,
    metalness: 0.1,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x0f294a,
    roughness: 0.22,
    metalness: 0.72,
  });

  // 1 & 2. Twin tapered catamaran pontoons (ExtrudeGeometry)
  const pontoonShape = new THREE.Shape();
  pontoonShape.moveTo(-1.55, -0.24);
  pontoonShape.lineTo(1.15, -0.24);
  pontoonShape.lineTo(1.85, 0);
  pontoonShape.lineTo(1.15, 0.24);
  pontoonShape.lineTo(-1.55, 0.24);
  pontoonShape.closePath();

  const pontoonGeo = new THREE.ExtrudeGeometry(pontoonShape, {
    depth: 0.4,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  pontoonGeo.rotateX(Math.PI / 2);
  pontoonGeo.center();

  [-0.82, 0.82].forEach((zOff) => {
    const sponson = new THREE.Mesh(pontoonGeo, hullMat);
    sponson.position.set(0, 0.18, zOff);
    sponson.castShadow = true;
    hullGroup.add(sponson);
  });

  // 3. Structural bridge deck + solar top deck array
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 1.62), deckMat);
  deck.position.set(-0.1, 0.44, 0);
  deck.castShadow = true;
  hullGroup.add(deck);

  const solarDeck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.88), solarMat);
  solarDeck.position.set(-0.2, 0.85, 0);
  hullGroup.add(solarDeck);

  // 4. Electronics & battery housing pod
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.96), alloyMat);
  cabin.position.set(-0.2, 0.66, 0);
  cabin.castShadow = true;
  hullGroup.add(cabin);

  // 5. Forward rescue recovery hoop + side grab rails (TubeGeometry)
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.95, 0.48, -0.68),
    new THREE.Vector3(1.62, 0.58, -0.36),
    new THREE.Vector3(1.72, 0.58, 0.36),
    new THREE.Vector3(0.95, 0.48, 0.68),
  ]);
  const hoop = new THREE.Mesh(
    new THREE.TubeGeometry(hoopCurve, 18, 0.045, 8, false),
    alloyMat
  );
  hullGroup.add(hoop);

  [-0.78, 0.78].forEach((zSide) => {
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.05, 0.52, zSide),
      new THREE.Vector3(-0.35, 0.68, zSide),
      new THREE.Vector3(0.65, 0.62, zSide),
    ]);
    const rail = new THREE.Mesh(
      new THREE.TubeGeometry(railCurve, 12, 0.028, 6, false),
      alloyMat
    );
    hullGroup.add(rail);
  });

  // 6. Mounted rescue ring buoy on aft deck
  const ringBuoy = new THREE.Mesh(
    new THREE.TorusGeometry(0.3, 0.08, 10, 20),
    buoyMat
  );
  ringBuoy.rotation.x = Math.PI / 2;
  ringBuoy.position.set(-0.98, 0.56, 0);
  hullGroup.add(ringBuoy);

  // 7. Sensor mast + LiDAR dome + rotating radar bar + port/starboard nav LEDs
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.075, 0.9, 8),
    alloyMat
  );
  mast.position.set(-0.25, 1.22, 0);
  hullGroup.add(mast);

  const lidar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.16, 14),
    deckMat
  );
  lidar.position.set(-0.25, 1.7, 0);
  hullGroup.add(lidar);

  const radarBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.06, 0.72),
    alloyMat
  );
  radarBar.position.set(-0.25, 1.84, 0);
  hullGroup.add(radarBar);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee })
  );
  beacon.position.set(-0.25, 1.96, 0);
  hullGroup.add(beacon);

  const portLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  portLight.position.set(0.65, 0.54, -0.82);
  hullGroup.add(portLight);

  const stbdLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x10b981 })
  );
  stbdLight.position.set(0.65, 0.54, 0.82);
  hullGroup.add(stbdLight);

  // 8. Twin shrouded aft thrusters
  const shroudGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12, 1, true);
  shroudGeo.rotateZ(Math.PI / 2);
  [-0.82, 0.82].forEach((zOff) => {
    const shroud = new THREE.Mesh(shroudGeo, deckMat);
    shroud.position.set(-1.58, 0.1, zOff);
    hullGroup.add(shroud);
  });

  // 9. V-shaped foam wake trail behind the stern
  const wakeShape = new THREE.Shape();
  wakeShape.moveTo(-1.4, -0.5);
  wakeShape.lineTo(-4.8, -1.6);
  wakeShape.lineTo(-4.4, 0);
  wakeShape.lineTo(-4.8, 1.6);
  wakeShape.lineTo(-1.4, 0.5);
  wakeShape.closePath();
  const wakeGeo = new THREE.ShapeGeometry(wakeShape);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeMesh = new THREE.Mesh(
    wakeGeo,
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  wakeMesh.position.y = 0.04;
  group.add(wakeMesh);

  return { group, hullGroup, customUsvSlot, radarBar, wakeMesh };
}

export interface HumanRig {
  group: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  torso: THREE.Mesh;
  head: THREE.Mesh;
  splashRing: THREE.Mesh;
}

// Composite 9-part articulated human-in-water model with high-vis rescue vest
export function buildHumanModel(): HumanRig {
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe2a886,
    roughness: 0.7,
    metalness: 0.05,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.45,
    metalness: 0.05,
    emissive: 0x431407,
  });
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    roughness: 0.25,
    metalness: 0.3,
    emissive: 0x713f12,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    roughness: 0.75,
    metalness: 0.05,
  });

  // 1. Torso with life-vest reflective strap
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.44, 6, 10), vestMat);
  torso.position.set(0, 0.14, 0);
  torso.castShadow = true;
  group.add(torso);

  const strap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.255, 0.255, 0.1, 12),
    reflectorMat
  );
  strap.position.set(0, 0.08, 0);
  torso.add(strap);

  // 2. Head + High-vis yellow rescue hood
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skinMat);
  head.position.set(0, 0.6, 0);
  head.castShadow = true;
  group.add(head);

  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.178, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.54),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 })
  );
  head.add(cap);

  // 3 & 4. Articulated arms
  const armGeo = new THREE.CapsuleGeometry(0.068, 0.44, 4, 8);
  armGeo.translate(0, -0.22, 0);

  const leftArm = new THREE.Mesh(armGeo, skinMat);
  leftArm.position.set(0, 0.32, -0.28);
  group.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, skinMat);
  rightArm.position.set(0, 0.32, 0.28);
  group.add(rightArm);

  // 5 & 6. Legs
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.5, 4, 8);
  [-0.1, 0.1].forEach((zOff) => {
    const leg = new THREE.Mesh(legGeo, suitMat);
    leg.position.set(0, -0.34, zOff);
    group.add(leg);
  });

  // 7. Water splash ring at surface
  const splashRing = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.82, 24),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  splashRing.rotation.x = -Math.PI / 2;
  splashRing.position.y = 0.05;
  group.add(splashRing);

  return { group, leftArm, rightArm, torso, head, splashRing };
}

// Composite 4–6 part obstacle models (bridge pier + girder, timber raft, rock, flooded building)
export function buildObstacleModel(obs: Obstacle, pbrSuite?: PbrMaterialSuite): THREE.Group {
  const group = new THREE.Group();
  group.position.set(obs.x, 0, obs.z);

  if (obs.kind === 'pier') {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.85,
      metalness: 0.08,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.68,
      metalness: 0.2,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('concrete', concreteMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.85,
      });
      pbrSuite.bindMaterial('concrete', capMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.65,
      });
    }
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.65,
    });

    const footing = new THREE.Mesh(
      new THREE.CylinderGeometry(obs.radius * 1.15, obs.radius * 1.25, 0.6, 12),
      capMat
    );
    footing.position.y = 0.1;
    group.add(footing);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(obs.radius * 0.9, obs.radius, obs.height, 12),
      concreteMat
    );
    base.position.y = obs.height * 0.35;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 2.15, 0.55, obs.radius * 1.6),
      capMat
    );
    cap.position.y = obs.height * 0.85;
    cap.castShadow = true;
    group.add(cap);

    // Damaged steel bridge girder stub
    const girder = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 1.6, 0.45, obs.radius * 3.1),
      steelMat
    );
    girder.position.y = obs.height * 0.98;
    girder.castShadow = true;
    group.add(girder);

    const warningBand = new THREE.Mesh(
      new THREE.CylinderGeometry(obs.radius * 0.94, obs.radius * 0.94, 0.35, 12),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42 })
    );
    warningBand.position.y = 0.65;
    group.add(warningBand);
  } else if (obs.kind === 'debris') {
    // Realistic uprooted tree trunks (bark texture + normal map, root wads, snapped branch stubs, wet dark timber base)
    const { oakBark, pineBark } = getObstacleAssets();
    const oakMat = new THREE.MeshStandardMaterial({
      map: oakBark.map,
      normalMap: oakBark.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
    });
    const pineMat = new THREE.MeshStandardMaterial({
      map: pineBark.map,
      normalMap: pineBark.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.02,
    });

    const seed = obs.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 17);
    const primaryLen = Math.max(3.4, obs.radius * 2.15);
    const primaryGeo = buildGnarledTrunkGeometry(primaryLen, 0.28 + obs.radius * 0.035, seed, true);
    const primaryTrunk = new THREE.Mesh(primaryGeo, seed % 2 === 0 ? oakMat : pineMat);
    primaryTrunk.position.set(0, 0.16, 0);
    primaryTrunk.rotation.set(0.03, ((seed % 7) - 3) * 0.14, 0.02);
    primaryTrunk.castShadow = true;
    primaryTrunk.receiveShadow = true;
    group.add(primaryTrunk);

    // Secondary crossed driftwood trunk wedged against main log
    const secondaryGeo = buildGnarledTrunkGeometry(primaryLen * 0.72, 0.2, seed + 31, false);
    const secondaryTrunk = new THREE.Mesh(secondaryGeo, seed % 2 === 0 ? pineMat : oakMat);
    secondaryTrunk.position.set(0.35, 0.26, 0.55);
    secondaryTrunk.rotation.set(-0.04, 0.52 - ((seed % 5) * 0.18), 0.06);
    secondaryTrunk.castShadow = true;
    secondaryTrunk.receiveShadow = true;
    group.add(secondaryTrunk);
  } else if (obs.kind === 'building') {
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x526072,
      roughness: 0.8,
      metalness: 0.12,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x8b4a39,
      roughness: 0.62,
      metalness: 0.12,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('concrete', wallMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.75,
      });
      pbrSuite.bindMaterial('roof_tile', roofMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.85,
      });
    }
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.2,
      metalness: 0.7,
    });
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 1.6, obs.height, obs.radius * 1.5),
      wallMat
    );
    block.position.y = obs.height * 0.4;
    block.castShadow = true;
    block.receiveShadow = true;
    group.add(block);

    const winBand = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 1.64, 0.65, obs.radius * 1.54),
      windowMat
    );
    winBand.position.y = obs.height * 0.58;
    group.add(winBand);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 1.75, 0.38, obs.radius * 1.65),
      roofMat
    );
    roof.position.y = obs.height * 0.92;
    group.add(roof);

    const hvac = new THREE.Mesh(
      new THREE.BoxGeometry(obs.radius * 0.6, 0.6, obs.radius * 0.6),
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.35,
        metalness: 0.65,
      })
    );
    hvac.position.set(0.4, obs.height * 1.02, 0.2);
    group.add(hvac);
  } else {
    // Hydrodynamically water-eroded river boulder outcrop: smooth upstream -X nose, glossy wet lower splash band, mossy crest
    const { rockTex } = getObstacleAssets();
    const rockMat = new THREE.MeshStandardMaterial({
      map: rockTex.map,
      normalMap: rockTex.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      vertexColors: true,
      roughness: 0.62, // Semi-polished stone & wet lower glaze
      metalness: 0.06,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('stone', rockMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 1.05,
      });
    }
    const baseSeed = obs.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 101);
    const rockGeos: THREE.BufferGeometry[] = [];
    const _rMatrix = new THREE.Matrix4();
    const _rPos = new THREE.Vector3();
    const _rQuat = new THREE.Quaternion();
    const _rEuler = new THREE.Euler();
    const _rScale = new THREE.Vector3();

    for (let i = 0; i < 4; i++) {
      const rGeo = buildFluvialBoulderGeometry(baseSeed + i * 29, 2, 1.05);
      const scaleFactor = obs.radius * (0.74 - i * 0.11);
      _rPos.set(
        (i - 1.4) * 0.62,
        0.26 + (i === 0 ? 0.18 : (i % 2) * 0.10),
        (i === 0 ? 0 : i % 2 === 0 ? 0.52 : -0.5)
      );
      _rEuler.set(0, ((i % 3) - 1) * 0.16, 0);
      _rQuat.setFromEuler(_rEuler);
      _rScale.set(
        scaleFactor * 1.06,
        Math.max(obs.height * (0.72 - i * 0.06), scaleFactor * 0.78),
        scaleFactor * 0.96
      );
      _rMatrix.compose(_rPos, _rQuat, _rScale);
      rGeo.applyMatrix4(_rMatrix);
      rockGeos.push(rGeo);
    }

    const mergedRocks = mergeGeometries(rockGeos, false);
    if (mergedRocks) {
      rockGeos.forEach((g) => g.dispose());
      const rockOutcrop = new THREE.Mesh(mergedRocks, rockMat);
      rockOutcrop.castShadow = true;
      rockOutcrop.receiveShadow = true;
      group.add(rockOutcrop);
    } else {
      for (const g of rockGeos) {
        const rock = new THREE.Mesh(g, rockMat);
        rock.castShadow = true;
        rock.receiveShadow = true;
        group.add(rock);
      }
    }
  }

  return group;
}

// Composite Rescue Command Jetty & Telemetry Mast on the upstream riverbank
export function buildRescueStation(
  scenario: ScenarioDefinition,
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const group = new THREE.Group();
  const baseX = -35;
  const baseZ = riverCenterZ(baseX, scenario.id) + macroRiverHalfWidth(baseX, scenario) + 3.2;
  const groundY = Math.max(0.2, groundHeightAt(baseX, baseZ, scenario));
  group.position.set(baseX, 0, baseZ);

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.82,
  });
  const shelterMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.68,
    metalness: 0.25,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('wood', woodMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.85,
    });
    pbrSuite.bindMaterial('concrete', shelterMat, {
      albedo: false,
      normal: true,
      roughness: true,
      normalScale: 0.7,
    });
  } else {
    woodMat.color.setHex(0x6b4c35);
  }

  // 1. Jetty pilings extending toward river edge (single GPU InstancedMesh)
  const pileGeo = new THREE.CylinderGeometry(0.16, 0.18, groundY + 1.4, 8);
  const pileInst = new THREE.InstancedMesh(pileGeo, woodMat, 8);
  const _pileDummy = new THREE.Object3D();
  let pileIdx = 0;
  for (let i = 0; i < 4; i++) {
    for (const xOff of [-1.4, 1.4]) {
      _pileDummy.position.set(xOff, (groundY + 0.6) * 0.5, -i * 1.25);
      _pileDummy.updateMatrix();
      pileInst.setMatrixAt(pileIdx++, _pileDummy.matrix);
    }
  }
  pileInst.instanceMatrix.needsUpdate = true;
  pileInst.computeBoundingSphere();
  group.add(pileInst);

  // 2. Pier deck platform
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.22, 4.6),
    woodMat
  );
  deck.position.set(0, groundY + 0.45, -1.6);
  deck.castShadow = true;
  group.add(deck);

  // 3. Field command shelter & telemetry tower
  const shelter = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.8, 2.4),
    shelterMat
  );
  shelter.position.set(-4.2, groundY + 0.9, 2.2);
  shelter.castShadow = true;
  group.add(shelter);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.14, 5.2, 8),
    steelMat
  );
  mast.position.set(-4.2, groundY + 3.4, 2.2);
  group.add(mast);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee })
  );
  beacon.position.set(-4.2, groundY + 6.05, 2.2);
  group.add(beacon);

  // 4. Amber shoreline safety bollard
  const bollard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.16, 0.75, 10),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 })
  );
  bollard.position.set(1.4, groundY + 0.9, -3.5);
  group.add(bollard);

  return group;
}

// Build continuous terrain mesh extending to horizon with PBR soil normal/roughness maps & multi-biome shading
export function buildTerrainMesh(
  scenario: ScenarioDefinition,
  soilMaps: {
    map: THREE.CanvasTexture;
    normalMap?: THREE.CanvasTexture;
    roughnessMap?: THREE.CanvasTexture;
  }
): THREE.Mesh {
  const width = 280;
  const depth = 240;
  const segX = 120;
  const segZ = 96;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cBed = new THREE.Color(0x4b5856);
  const cWetMud = new THREE.Color(0x5a5042);
  const cGravel = new THREE.Color(0x8e8678);
  const cSoil = new THREE.Color(0xc9bba8);
  const cMeadow = new THREE.Color(0xffffff);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = groundHeightAt(x, z, scenario);
    pos.setY(i, y);

    const patch =
      0.5 + 0.5 * Math.sin(x * 0.085 + Math.cos(z * 0.075) * 1.4) * Math.cos(z * 0.095);

    if (y < -0.25) {
      tmp.copy(cBed);
    } else if (y < 0.25) {
      const t = (y + 0.25) / 0.5;
      tmp.copy(cBed).lerp(cWetMud, t);
    } else if (y < 0.78) {
      const t = (y - 0.25) / 0.53;
      tmp.copy(cWetMud).lerp(cGravel, t);
    } else if (y < 1.75) {
      const t = (y - 0.78) / 0.97;
      tmp.copy(cGravel).lerp(cMeadow, t);
    } else {
      tmp.copy(cMeadow).lerp(cSoil, patch * 0.28);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: soilMaps.map,
    normalMap: soilMaps.normalMap ?? null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: soilMaps.roughnessMap ?? null,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// Build distant foothills / mountain horizon ridge ring with rocky alpine shading
export function buildHorizonRidges(scenario: ScenarioDefinition): THREE.Mesh {
  const segments = 96;
  const innerR = 90;
  const outerR = 152;
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 5);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cFoot = new THREE.Color(scenario.id === 'urban_flood' ? 0x2a3442 : 0x29372e);
  const cRock = new THREE.Color(scenario.id === 'urban_flood' ? 0x3b4656 : 0x454c4a);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    // Keep river corridor lower along +-X ends so the river looks continuous
    const corridorMask = Math.min(1, Math.abs(Math.sin(angle)) * 1.45 + 0.22);
    const t = Math.max(0, (r - innerR) / (outerR - innerR));
    const ridgeNoise =
      10.5 +
      6.8 * Math.sin(angle * 5 + 0.4) +
      4.8 * Math.cos(angle * 9 - 1.1) +
      2.6 * Math.sin(angle * 17 + r * 0.06);
    const peakScale = scenario.id === 'mountain_flash' ? 1.55 : 0.98;
    const h = Math.sin(t * Math.PI) * ridgeNoise * corridorMask * peakScale + 1.2;
    pos.setY(i, h);

    tmp.copy(cFoot).lerp(cRock, Math.min(1, h / 18));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.04,
  });
  return new THREE.Mesh(geo, mat);
}

// Build InstancedMesh riverbank riprap stones along waterline
export function buildShorelineRocks(scenario: ScenarioDefinition): THREE.InstancedMesh {
  const count = 90;
  const geo = new THREE.DodecahedronGeometry(0.68, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = -85 + (i / count) * 170 + Math.sin(i * 7.3) * 1.8;
    const cz = riverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z =
      cz + side * (hw + 1.4 + Math.abs(Math.cos(i * 4.1)) * 2.4);
    if (x > -45 && x < -27 && z > cz + hw - 1 && z < cz + hw + 10) continue;
    const y = Math.max(0.15, groundHeightAt(x, z, scenario));
    dummy.position.set(x, y - 0.15, z);
    dummy.rotation.set(i * 0.5, i * 1.2, i * 0.3);
    dummy.scale.set(
      0.8 + (i % 4) * 0.25,
      0.5 + (i % 3) * 0.18,
      0.7 + (i % 5) * 0.2
    );
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    color.setHSL(0.08, 0.08, 0.26 + (i % 5) * 0.04);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// Build InstancedMesh riverbank trees (>50 instances with 2-tier crowns, scale & tint variation)
export function buildRiverbankTrees(
  scenario: ScenarioDefinition
): {
  trunks: THREE.InstancedMesh;
  lowerCrowns: THREE.InstancedMesh;
  upperCrowns: THREE.InstancedMesh;
} {
  const spots: { x: number; y: number; z: number; scale: number }[] = [];

  for (let i = 0; i < 84; i++) {
    const s1 = Math.abs(Math.sin(i * 19.31 + 1.7));
    const s2 = Math.abs(Math.cos(i * 43.17 + 0.9));
    const x = -92 + s1 * 184;
    const side = i % 2 === 0 ? 1 : -1;
    const cz = riverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + 6.5 + s2 * 44);
    if (x > -46 && x < -26 && z > cz + hw - 1 && z < cz + hw + 11) continue;
    const y = groundHeightAt(x, z, scenario);
    if (y > 0.45) {
      spots.push({ x, y, z, scale: 0.85 + (i % 5) * 0.1 });
    }
  }

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 7);
  trunkGeo.translate(0, 1.1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x4a3222,
    roughness: 0.92,
  });

  const lowerGeo = new THREE.ConeGeometry(1.55, 2.8, 8);
  lowerGeo.translate(0, 2.6, 0);
  const upperGeo = new THREE.ConeGeometry(1.12, 2.5, 8);
  upperGeo.translate(0, 4.1, 0);

  const crownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.02,
  });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const lowerCrowns = new THREE.InstancedMesh(lowerGeo, crownMat, spots.length);
  const upperCrowns = new THREE.InstancedMesh(upperGeo, crownMat, spots.length);
  trunks.castShadow = true;
  lowerCrowns.castShadow = true;
  upperCrowns.castShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  spots.forEach((sp, idx) => {
    dummy.position.set(sp.x, sp.y - 0.1, sp.z);
    dummy.rotation.set(0, idx * 0.9, 0);
    dummy.scale.setScalar(sp.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    lowerCrowns.setMatrixAt(idx, dummy.matrix);
    upperCrowns.setMatrixAt(idx, dummy.matrix);

    color.setHSL(0.33 + (idx % 4) * 0.018, 0.44, 0.17 + (idx % 3) * 0.028);
    lowerCrowns.setColorAt(idx, color);
    color.setHSL(0.33 + (idx % 4) * 0.018, 0.46, 0.22 + (idx % 3) * 0.028);
    upperCrowns.setColorAt(idx, color);
  });

  trunks.instanceMatrix.needsUpdate = true;
  lowerCrowns.instanceMatrix.needsUpdate = true;
  upperCrowns.instanceMatrix.needsUpdate = true;
  if (lowerCrowns.instanceColor) lowerCrowns.instanceColor.needsUpdate = true;
  if (upperCrowns.instanceColor) upperCrowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  lowerCrowns.computeBoundingSphere();
  upperCrowns.computeBoundingSphere();

  return { trunks, lowerCrowns, upperCrowns };
}
