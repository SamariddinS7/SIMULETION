import * as THREE from 'three';
import {
  DAM_TAILWATER_SURFACE_Y,
  damArchOffsetAt,
  getGlacialDamInfo,
} from '../sim/hydrology';
import { ScenarioDefinition } from '../sim/types';
import { createCanyonRockTextures, createConcreteTextures } from '../dam/materials';

export interface GlacialLakeDamSystem {
  group: THREE.Group;
  outflowGroup: THREE.Group;
  alignOutflowToDam: (downstreamToeX?: number | null) => void;
  update: (
    elapsed: number,
    currentSpeed: number,
    overtopIntensity: number,
    sluiceGateOpenPct?: number,
    spillwayGateOpenPct?: number,
    sluiceVelocityMps?: number
  ) => void;
  dispose: () => void;
}

const DAM_WATER_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const DAM_WATER_FRAGMENT_SHADER = `
  precision highp float;
  uniform float time;
  uniform float currentSpeed;
  uniform float intensity;
  uniform float isOvertop;
  uniform vec3 fogColor;
  uniform float fogDensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float flowRate = time * (3.6 + currentSpeed * 1.15 + isOvertop * 2.8);
    float n1 = noise(vec2(vUv.x * 18.0, vUv.y * 12.0 + flowRate));
    float n2 = noise(vec2(vUv.x * 38.0 - time * 0.7, vUv.y * 22.0 + flowRate * 1.45));

    vec3 deepTeal = vec3(0.012, 0.064, 0.112);
    vec3 shallowTeal = vec3(0.036, 0.152, 0.198);
    vec3 col = mix(deepTeal, shallowTeal, clamp(n1 * 0.6 + vUv.y * 0.4, 0.0, 1.0));

    float viewDist = length(cameraPosition - vWorldPos);
    float foamDetailFade = 1.0 - smoothstep(450.0, 1800.0, viewDist);
    float streak = smoothstep(0.35, 0.86, n1 * 0.55 + mix(0.5, n2, foamDetailFade) * 0.45);
    float crestWhite = smoothstep(0.08, 0.92, vUv.y) * (0.45 + 0.55 * streak);
    float plungeFoam = smoothstep(0.55, 1.0, vUv.y) * (0.64 + 0.36 * mix(0.5, n2, foamDetailFade));
    float foam = clamp(crestWhite * (0.50 + 0.50 * isOvertop) + plungeFoam * 0.85, 0.0, 0.95);
    col = mix(col, vec3(0.84, 0.91, 0.96), foam);

    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * viewDist * viewDist);
    col = mix(col, fogColor, clamp(fogFactor, 0.0, 1.0));

    float edgeFeather = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    float alpha = clamp((0.84 + 0.16 * foam) * intensity * edgeFeather, 0.0, 0.98);
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function buildGlacialLakeDamSystem(
  scenario: ScenarioDefinition,
  horizonHex: number,
  fogDensity: number,
  isSoftwareGl = false
): GlacialLakeDamSystem {
  const dam = getGlacialDamInfo(scenario);

  // Main superstructure group (hidden if replaced by custom GLB)
  const group = new THREE.Group();
  group.name = 'GlacialLakeArchDam';

  // Permanent internal bottom outlet + tailrace discharge stream group (active in all dam modes)
  const outflowGroup = new THREE.Group();
  outflowGroup.name = 'DamBottomOutflowSystem';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const concreteTex = createConcreteTextures();
  concreteTex.map.repeat.set(3, 3);
  concreteTex.roughnessMap.repeat.set(3, 3);
  concreteTex.bumpMap.repeat.set(3, 3);

  const concreteLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8a9199,
      map: concreteTex.map,
      roughnessMap: isSoftwareGl ? null : concreteTex.roughnessMap,
      bumpMap: isSoftwareGl ? null : concreteTex.bumpMap,
      bumpScale: 0.24,
      roughness: 0.86,
      metalness: 0.02,
    })
  );
  const concreteDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6f767e,
      map: concreteTex.map,
      roughnessMap: isSoftwareGl ? null : concreteTex.roughnessMap,
      bumpMap: isSoftwareGl ? null : concreteTex.bumpMap,
      bumpScale: 0.28,
      roughness: 0.89,
      metalness: 0.03,
    })
  );
  const jointSeamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x353b42,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  const asphaltRoadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22262a,
      roughness: 0.92,
      metalness: 0.05,
    })
  );
  const roadMarkingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
    })
  );
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x222830,
      roughness: 0.42,
      metalness: 0.82,
    })
  );
  const bronzeRailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb67622,
      roughness: 0.45,
      metalness: 0.65,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.15,
      metalness: 0.85,
      transparent: true,
      opacity: 0.72,
    })
  );
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const lampGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  const culvertVoidMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x05080d }));

  const damHeight = dam.crestY - dam.baseBedY; // 86m
  const halfSpan = dam.widthM * 0.5; // 190m
  const embedDepthM = 8.0; // Extend concrete monoliths 8m deep into canyon bedrock floor
  const fullHeight = damHeight + embedDepthM;
  const foundationBottomY = dam.baseBedY - embedDepthM; // 338m

  const archOffsetAt = (zRel: number) => damArchOffsetAt(zRel, dam.widthM);

  // ============================================================================
  // 1. Double-Curvature Arch-Gravity Concrete Dam Body (Hoover / Inguri style)
  //    Tapered downstream batter + extended bedrock footing embedded into both canyon cliffs
  // ============================================================================
  const zSegs = 40;
  const ySegs = 12;
  const totalSpanZ = dam.widthM + 46.0; // ±213m: penetrates deep into granite canyon walls on both flanks
  const zMinRel = -totalSpanZ * 0.5;
  const zMaxRel = totalSpanZ * 0.5;

  const bodyPos: number[] = [];
  const bodyUv: number[] = [];
  const bodyIdx: number[] = [];

  // Cross-section profile coordinates along curved arch centerline:
  // Upstream wall presses slightly forward toward reservoir at base; downstream batter curves gracefully outward
  const sampleWallX = (zRel: number, yNorm: number, isDownstream: boolean): number => {
    const archX = dam.x + archOffsetAt(zRel);
    const inv = 1 - yNorm;
    if (!isDownstream) {
      return archX - 7.5 - inv * 24.0;
    }
    return archX + 6.5 + Math.pow(inv, 1.24) * 62.0;
  };

  const sampleCrestTopY = (zRel: number): number => {
    const absZ = Math.abs(zRel);
    if (absZ <= dam.spillwayHalfWidthM) {
      return dam.spillwayCrestY;
    }
    if (absZ <= dam.spillwayHalfWidthM + 4.0) {
      const t = (absZ - dam.spillwayHalfWidthM) / 4.0;
      return dam.spillwayCrestY + t * (dam.crestY - dam.spillwayCrestY);
    }
    return dam.crestY;
  };

  const buildShellSurface = (isDownstream: boolean) => {
    const baseV = bodyPos.length / 3;
    const cols = zSegs + 1;
    for (let iy = 0; iy <= ySegs; iy++) {
      const yNorm = iy / ySegs;
      for (let iz = 0; iz <= zSegs; iz++) {
        const tz = iz / zSegs;
        const zRel = zMinRel + tz * (zMaxRel - zMinRel);
        const topY = sampleCrestTopY(zRel);
        const y = foundationBottomY + yNorm * (topY - foundationBottomY);
        const x = sampleWallX(zRel, yNorm, isDownstream);
        bodyPos.push(x, y, dam.z + zRel);
        bodyUv.push(tz * 12, yNorm * 4);
      }
    }
    for (let iy = 0; iy < ySegs; iy++) {
      for (let iz = 0; iz < zSegs; iz++) {
        const a = baseV + iy * cols + iz;
        const b = baseV + iy * cols + iz + 1;
        const c = baseV + (iy + 1) * cols + iz + 1;
        const d = baseV + (iy + 1) * cols + iz;
        if (isDownstream) {
          bodyIdx.push(a, b, c, a, c, d);
        } else {
          bodyIdx.push(a, c, b, a, d, c);
        }
      }
    }
  };

  buildShellSurface(false);
  buildShellSurface(true);

  // Top crest deck cap closing upstream-to-downstream faces
  {
    const baseV = bodyPos.length / 3;
    for (let iz = 0; iz <= zSegs; iz++) {
      const tz = iz / zSegs;
      const zRel = zMinRel + tz * (zMaxRel - zMinRel);
      const topY = sampleCrestTopY(zRel);
      const xUp = sampleWallX(zRel, 1, false);
      const xDown = sampleWallX(zRel, 1, true);
      bodyPos.push(xUp, topY, dam.z + zRel);
      bodyUv.push(tz * 12, 0);
      bodyPos.push(xDown, topY, dam.z + zRel);
      bodyUv.push(tz * 12, 1);
    }
    for (let iz = 0; iz < zSegs; iz++) {
      const a = baseV + iz * 2;
      const b = baseV + iz * 2 + 1;
      const c = baseV + (iz + 1) * 2 + 1;
      const d = baseV + (iz + 1) * 2;
      bodyIdx.push(a, c, b, a, d, c);
    }
  }

  const damBodyGeo = trackGeo(new THREE.BufferGeometry());
  damBodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
  damBodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bodyUv, 2));
  damBodyGeo.setIndex(bodyIdx);
  damBodyGeo.computeVertexNormals();

  const damBodyMesh = new THREE.Mesh(damBodyGeo, concreteLightMat);
  damBodyMesh.castShadow = true;
  damBodyMesh.receiveShadow = true;
  group.add(damBodyMesh);

  // Vertical Contraction Joint Buttress Ribs along downstream face (realistic monolith blocks)
  const numJoints = 16;
  for (let i = 1; i < numJoints; i++) {
    const tz = i / numJoints;
    const zRel = -halfSpan + tz * dam.widthM;
    if (Math.abs(zRel) < dam.spillwayHalfWidthM - 2) continue;
    const archX = dam.x + archOffsetAt(zRel);

    const seamGeo = trackGeo(new THREE.BoxGeometry(44, fullHeight * 0.96, 1.55));
    const seam = new THREE.Mesh(seamGeo, jointSeamMat);
    seam.position.set(archX + 18, foundationBottomY + fullHeight * 0.48, dam.z + zRel);
    seam.rotation.z = 0.24;
    group.add(seam);
  }

  // Heavy Rock-Anchored Canyon Wing Thrust Abutment Blocks (deep inside left & right cliffs)
  for (const side of [-1, 1]) {
    const flankZ = dam.z + side * (halfSpan - 18);
    const flankX = dam.x + archOffsetAt(side * (halfSpan - 18));
    const thrustGeo = trackGeo(new THREE.BoxGeometry(84, fullHeight + 10, 74));
    const thrust = new THREE.Mesh(thrustGeo, concreteDarkMat);
    thrust.position.set(flankX + 18, foundationBottomY + (fullHeight + 10) * 0.5, flankZ);
    thrust.rotation.y = side * 0.18;
    thrust.castShadow = true;
    thrust.receiveShadow = true;
    group.add(thrust);
  }

  // ============================================================================
  // 2. Curved Crest Highway Deck, Parapets, Lampposts & Cliffside Approaches
  // ============================================================================
  const roadSegs = 36;
  const roadHalfW = 7.0;
  const roadZMin = -halfSpan - 28;
  const roadZMax = halfSpan + 28;
  const roadPos: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];

  for (let i = 0; i <= roadSegs; i++) {
    const t = i / roadSegs;
    const zRel = roadZMin + t * (roadZMax - roadZMin);
    const cx = dam.x + archOffsetAt(zRel) - 0.5;
    roadPos.push(cx - roadHalfW, dam.crestY + 1.4, dam.z + zRel);
    roadUv.push(0, t * 22);
    roadPos.push(cx + roadHalfW, dam.crestY + 1.4, dam.z + zRel);
    roadUv.push(1, t * 22);
  }
  for (let i = 0; i < roadSegs; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2 + 1;
    const d = (i + 1) * 2;
    roadIdx.push(a, c, b, a, d, c);
  }
  const roadGeo = trackGeo(new THREE.BufferGeometry());
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadDeck = new THREE.Mesh(roadGeo, asphaltRoadMat);
  roadDeck.receiveShadow = true;
  group.add(roadDeck);

  // Curved safety parapets & dashed centerline along arched crest
  for (let i = 0; i < roadSegs; i++) {
    const t0 = i / roadSegs;
    const t1 = (i + 1) / roadSegs;
    const z0 = roadZMin + t0 * (roadZMax - roadZMin);
    const z1 = roadZMin + t1 * (roadZMax - roadZMin);
    const zMid = 0.5 * (z0 + z1);
    const x0 = dam.x + archOffsetAt(z0) - 0.5;
    const x1 = dam.x + archOffsetAt(z1) - 0.5;
    const xMid = 0.5 * (x0 + x1);
    const segLen = Math.hypot(x1 - x0, z1 - z0) + 0.4;
    const yaw = Math.atan2(x1 - x0, z1 - z0);

    for (const side of [-1, 1]) {
      const pGeo = trackGeo(new THREE.BoxGeometry(1.1, 1.5, segLen));
      const parapet = new THREE.Mesh(pGeo, concreteLightMat);
      parapet.position.set(xMid + side * (roadHalfW - 0.5), dam.crestY + 2.1, dam.z + zMid);
      parapet.rotation.y = -yaw;
      parapet.castShadow = true;
      group.add(parapet);
    }

    if (i % 2 === 0) {
      const dashGeo = trackGeo(new THREE.BoxGeometry(0.35, 0.08, segLen * 0.65));
      const dash = new THREE.Mesh(dashGeo, roadMarkingMat);
      dash.position.set(xMid, dam.crestY + 1.46, dam.z + zMid);
      dash.rotation.y = -yaw;
      group.add(dash);
    }
  }

  // Observation balconies + curved crest lampposts + flank abutment pylons
  const lookoutZOffsets = [-dam.spillwayHalfWidthM - 28, -24, 24, dam.spillwayHalfWidthM + 28];
  for (const lz of lookoutZOffsets) {
    const lx = dam.x + archOffsetAt(lz) + roadHalfW + 1.8;
    const lookoutGeo = trackGeo(new THREE.CylinderGeometry(4.6, 3.8, 2.0, 16, 1, false, 0, Math.PI));
    const lookout = new THREE.Mesh(lookoutGeo, concreteLightMat);
    lookout.position.set(lx, dam.crestY + 0.8, dam.z + lz);
    lookout.rotation.y = Math.PI * 0.5;
    lookout.castShadow = true;
    group.add(lookout);

    const railGeo = trackGeo(new THREE.TorusGeometry(4.4, 0.16, 8, 16, Math.PI));
    const rail = new THREE.Mesh(railGeo, bronzeRailMat);
    rail.position.set(lx, dam.crestY + 2.7, dam.z + lz);
    rail.rotation.x = Math.PI * 0.5;
    rail.rotation.z = Math.PI * 0.5;
    group.add(rail);
  }

  const lampCount = 12;
  for (let li = 0; li < lampCount; li++) {
    const lz = -halfSpan + 24 + (li / (lampCount - 1)) * (dam.widthM - 48);
    const lx = dam.x + archOffsetAt(lz) + roadHalfW - 0.9;
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.28, 5.0, 8));
    const post = new THREE.Mesh(postGeo, darkSteelMat);
    post.position.set(lx, dam.crestY + 4.2, dam.z + lz);
    group.add(post);

    const bulbGeo = trackGeo(new THREE.SphereGeometry(0.36, 8, 8));
    const bulb = new THREE.Mesh(bulbGeo, lampGlowMat);
    bulb.position.set(lx - 0.3, dam.crestY + 6.8, dam.z + lz);
    group.add(bulb);
  }

  for (const pylonZ of [-144, 144]) {
    const px = dam.x + archOffsetAt(pylonZ);
    const pylonGeo = trackGeo(new THREE.BoxGeometry(6.2, 13, 6.2));
    const pylon = new THREE.Mesh(pylonGeo, concreteLightMat);
    pylon.position.set(px, dam.crestY + 6.5, dam.z + pylonZ);
    pylon.castShadow = true;
    group.add(pylon);

    const bMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.3, 12, 10)), beaconMat);
    bMesh.position.set(px, dam.crestY + 13.8, dam.z + pylonZ);
    group.add(bMesh);
  }

  // ============================================================================
  // 3. Central 3-Bay Ogee Spillway, Hoist Piers, Radial Gates & Curved Chute
  // ============================================================================
  const gateBays = 3;
  const totalSpillwayWidth = dam.spillwayHalfWidthM * 2; // 96m
  const bayWidth = totalSpillwayWidth / gateBays; // 32m
  const numPiers = gateBays + 1;

  for (let p = 0; p < numPiers; p++) {
    const pz = -dam.spillwayHalfWidthM + p * bayWidth;
    const px = dam.x + archOffsetAt(pz);
    const pierH = dam.crestY - dam.spillwayCrestY + 8.5;
    const pierGeo = trackGeo(new THREE.BoxGeometry(22, pierH, 4.2));
    const pier = new THREE.Mesh(pierGeo, concreteLightMat);
    pier.position.set(px + 1, dam.spillwayCrestY + pierH * 0.5 - 1.0, dam.z + pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);

    const noseGeo = trackGeo(new THREE.CylinderGeometry(2.1, 2.1, pierH, 12));
    const nose = new THREE.Mesh(noseGeo, concreteLightMat);
    nose.position.set(px - 10, dam.spillwayCrestY + pierH * 0.5 - 1.0, dam.z + pz);
    nose.castShadow = true;
    group.add(nose);

    const capGeo = trackGeo(new THREE.BoxGeometry(24, 4.2, 5.0));
    const cap = new THREE.Mesh(capGeo, concreteLightMat);
    cap.position.set(px + 1, dam.crestY + 4.8, dam.z + pz);
    cap.rotation.z = -0.06;
    cap.castShadow = true;
    group.add(cap);
  }

  const radialGateGroups: THREE.Group[] = [];
  for (let b = 0; b < gateBays; b++) {
    const gz = -dam.spillwayHalfWidthM + (b + 0.5) * bayWidth;
    const gx = dam.x + archOffsetAt(gz);
    const gateGroup = new THREE.Group();
    gateGroup.position.set(gx + 1, dam.spillwayCrestY + 3.8, dam.z + gz);

    const gateGeo = trackGeo(
      new THREE.CylinderGeometry(10.0, 10.0, bayWidth - 4.2, 16, 1, false, 0, Math.PI * 0.44)
    );
    const gate = new THREE.Mesh(gateGeo, darkSteelMat);
    gate.rotation.z = Math.PI * 0.5;
    gate.rotation.y = -Math.PI * 0.22;
    gate.castShadow = true;
    gateGroup.add(gate);

    for (const armSide of [-1, 1]) {
      const armGeo = trackGeo(new THREE.BoxGeometry(9.5, 1.3, 1.1));
      const arm = new THREE.Mesh(armGeo, darkSteelMat);
      arm.position.set(3.0, -1.2, armSide * (bayWidth * 0.5 - 2.2));
      arm.rotation.z = -0.4;
      gateGroup.add(arm);
    }
    radialGateGroups.push(gateGroup);
    group.add(gateGroup);
  }

  // Spillway Chute Training Walls flanking the downstream chute face
  const chuteWidth = totalSpillwayWidth + 4;
  const dxChute = 78.0;
  const dyChute = dam.spillwayCrestY - DAM_TAILWATER_SURFACE_Y;
  const chuteLen = Math.hypot(dxChute, dyChute);
  const chuteAngle = -Math.atan2(dyChute, dxChute);

  for (const side of [-1, 1]) {
    const wallGeo = trackGeo(new THREE.BoxGeometry(chuteLen, 12, 3.6));
    const wall = new THREE.Mesh(wallGeo, concreteLightMat);
    wall.position.set(
      dam.x - 10 + dxChute * 0.5,
      DAM_TAILWATER_SURFACE_Y + dyChute * 0.5 + 3.0,
      dam.z + side * (chuteWidth * 0.5)
    );
    wall.rotation.z = chuteAngle;
    wall.castShadow = true;
    group.add(wall);
  }

  // ============================================================================
  // 4. Hydroelectric Powerhouse (GES) Embedded at Toe Bank + Penstocks + Draft Tubes
  // ============================================================================
  const powerX = dam.x + 56;
  const powerZ = dam.z - 52;
  const powerW = 36;
  const powerH = 28;
  const powerD = 26;

  // Powerhouse extends down into bedrock (338m) so zero gap beneath
  const powerhouseGeo = trackGeo(new THREE.BoxGeometry(powerD, powerH + 8, powerW));
  const powerhouse = new THREE.Mesh(powerhouseGeo, concreteLightMat);
  powerhouse.position.set(powerX, foundationBottomY + (powerH + 8) * 0.5, powerZ);
  powerhouse.castShadow = true;
  powerhouse.receiveShadow = true;
  group.add(powerhouse);

  const windowGeo = trackGeo(new THREE.PlaneGeometry(powerW * 0.84, 5.5));
  const hallWindow = new THREE.Mesh(windowGeo, glassMat);
  hallWindow.position.set(powerX + powerD * 0.5 + 0.1, dam.baseBedY + powerH * 0.65, powerZ);
  hallWindow.rotation.y = Math.PI * 0.5;
  group.add(hallWindow);

  // Twin Steel Penstocks descending down the concrete dam face into turbine hall
  const penstockTopY = dam.crestY - 34;
  const penstockBotY = dam.baseBedY + 9;
  const penstockDrop = penstockTopY - penstockBotY;
  const penstockRun = 48;
  const penstockLen = Math.hypot(penstockRun, penstockDrop);
  const penstockAngle = -Math.atan2(penstockDrop, penstockRun);

  for (let ps = 0; ps < 2; ps++) {
    const psZ = powerZ - 6.5 + ps * 13;
    const pMidX = dam.x + archOffsetAt(psZ - dam.z) + 22;
    const penstockGeo = trackGeo(new THREE.CylinderGeometry(2.5, 2.5, penstockLen, 16));
    const penstock = new THREE.Mesh(penstockGeo, darkSteelMat);
    penstock.position.set(pMidX, penstockBotY + penstockDrop * 0.5, psZ);
    penstock.rotation.z = penstockAngle;
    penstock.castShadow = true;
    group.add(penstock);

    const saddleGeo = trackGeo(new THREE.BoxGeometry(8.5, 22, 7.2));
    const saddle = new THREE.Mesh(saddleGeo, concreteDarkMat);
    saddle.position.set(pMidX + 4, penstockBotY + 20, psZ);
    group.add(saddle);
  }

  // 3 Submerged / Waterline Turbine Draft-Tube Outlets discharging into tailrace
  for (let dt = -1; dt <= 1; dt++) {
    const dtZ = powerZ + dt * 10;
    const portalGeo = trackGeo(new THREE.BoxGeometry(5.5, 5.2, 5.2));
    const portal = new THREE.Mesh(portalGeo, culvertVoidMat);
    portal.position.set(powerX + powerD * 0.5 - 1.5, DAM_TAILWATER_SURFACE_Y - 0.8, dtZ);
    group.add(portal);
  }

  // ============================================================================
  // 5. Upstream Concrete Intake Towers (Rooted in Bedrock behind Arch Wall)
  // ============================================================================
  const towerH = fullHeight + 5;
  for (const tz of [dam.z - 54, dam.z + 54]) {
    const tx = dam.x - 42;
    const towerGeo = trackGeo(new THREE.CylinderGeometry(6.8, 8.2, towerH, 16));
    const tower = new THREE.Mesh(towerGeo, concreteLightMat);
    tower.position.set(tx, foundationBottomY + towerH * 0.5, tz);
    tower.castShadow = true;
    tower.receiveShadow = true;
    group.add(tower);

    const topGeo = trackGeo(new THREE.CylinderGeometry(7.8, 7.8, 5.2, 16));
    const topRoom = new THREE.Mesh(topGeo, concreteDarkMat);
    topRoom.position.set(tx, dam.crestY + 2.8, tz);
    topRoom.castShadow = true;
    group.add(topRoom);

    const targetArchX = dam.x + archOffsetAt(tz - dam.z) - 4;
    const bridgeLen = Math.abs(tx - targetArchX);
    const bridgeGeo = trackGeo(new THREE.BoxGeometry(bridgeLen, 2.0, 3.0));
    const bridge = new THREE.Mesh(bridgeGeo, darkSteelMat);
    bridge.position.set(0.5 * (tx + targetArchX), dam.crestY + 1.4, tz);
    bridge.castShadow = true;
    group.add(bridge);
  }

  // ============================================================================
  // 6. Crest Spillway Waterfall Sheet (active only during flood / gate opening)
  // ============================================================================
  const spillwayFlowGeo = trackGeo(new THREE.PlaneGeometry(chuteWidth * 0.92, 178, 20, 22));
  const spPos = spillwayFlowGeo.attributes.position;
  for (let i = 0; i < spPos.count; i++) {
    const uX = spPos.getX(i);
    const vY = spPos.getY(i);
    const tDown = 0.5 - vY / 178;
    const worldX = dam.x + archOffsetAt(uX) + 2 + tDown * 84.0;
    const worldY =
      dam.spillwayCrestY + 0.5 - Math.pow(tDown, 1.32) * (dam.spillwayCrestY - DAM_TAILWATER_SURFACE_Y + 0.5);
    const worldZ = dam.z + uX;
    spPos.setXYZ(i, worldX, worldY, worldZ);
  }
  spillwayFlowGeo.computeVertexNormals();

  const spillwayFlowMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: DAM_WATER_VERTEX_SHADER,
      fragmentShader: DAM_WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        time: { value: 0 },
        currentSpeed: { value: scenario.baseCurrentMps },
        intensity: { value: 1.0 },
        isOvertop: { value: 0.0 },
        fogColor: { value: new THREE.Color(horizonHex) },
        fogDensity: { value: fogDensity },
      },
    })
  );
  const spillwayFlowMesh = new THREE.Mesh(spillwayFlowGeo, spillwayFlowMat);
  spillwayFlowMesh.renderOrder = 3;
  spillwayFlowMesh.frustumCulled = false;
  group.add(spillwayFlowMesh);

  // Overtop surge sheet (emergency crest flood)
  const overtopGeo = trackGeo(new THREE.PlaneGeometry(dam.widthM * 0.86, 188, 30, 20));
  const otPos = overtopGeo.attributes.position;
  for (let i = 0; i < otPos.count; i++) {
    const zRel = otPos.getX(i);
    const vY = otPos.getY(i);
    const tDown = 0.5 - vY / 188;
    const archX = dam.x + archOffsetAt(zRel);
    const worldX = archX - 2 + tDown * 98.0;
    const worldY = dam.crestY + 2.2 - Math.pow(tDown, 1.44) * (dam.crestY - DAM_TAILWATER_SURFACE_Y + 2);
    otPos.setXYZ(i, worldX, worldY, dam.z + zRel);
  }
  overtopGeo.computeVertexNormals();

  const overtopMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: DAM_WATER_VERTEX_SHADER,
      fragmentShader: DAM_WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        time: { value: 0 },
        currentSpeed: { value: scenario.baseCurrentMps },
        intensity: { value: 0.0 },
        isOvertop: { value: 1.0 },
        fogColor: { value: new THREE.Color(horizonHex) },
        fogDensity: { value: fogDensity },
      },
    })
  );
  const overtopMesh = new THREE.Mesh(overtopGeo, overtopMat);
  overtopMesh.renderOrder = 5;
  overtopMesh.frustumCulled = false;
  overtopMesh.visible = false;
  group.add(overtopMesh);

  // ============================================================================
  // 7. PERMANENT BOTTOM-OF-DAM INTERNAL OUTFLOW HEADWALL, TUNNEL & DISCHARGE STREAM
  //    Enclosed completely inside solid reinforced concrete anchored to bedrock
  // ============================================================================
  const sluiceBaseY = dam.baseBedY + 2.2; // 348.2m (right at bottom riverbed & tailwater)
  const sluiceHeightM = 11.2;
  const sluiceWidthM = 18.0;
  const defaultToeX = dam.x + 12.0;

  const rockTex = createCanyonRockTextures();
  rockTex.map.repeat.set(2, 2);
  const abutmentRockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x676460,
      map: rockTex.map,
      roughnessMap: isSoftwareGl ? null : rockTex.roughnessMap,
      bumpMap: isSoftwareGl ? null : rockTex.bumpMap,
      bumpScale: 0.45,
      roughness: 0.94,
      metalness: 0.02,
    })
  );

  // Solid concrete headwall encasement blocks (left wing, right wing, upper brow + deep apron floor)
  // Fully encloses the recessed tunnel void so no black back box ever juts into open air!
  const sidePierW = 9.0;
  const headwallDepthX = 62.0;
  const headwallTopY = sluiceBaseY + sluiceHeightM + 8.5;
  const headwallHeight = headwallTopY - foundationBottomY;
  const headwallCenterX = defaultToeX - headwallDepthX * 0.42;

  for (const side of [-1, 1]) {
    const pierGeo = trackGeo(new THREE.BoxGeometry(headwallDepthX, headwallHeight, sidePierW));
    const pier = new THREE.Mesh(pierGeo, concreteDarkMat);
    pier.position.set(
      headwallCenterX,
      foundationBottomY + headwallHeight * 0.5,
      dam.z + side * (sluiceWidthM * 0.5 + sidePierW * 0.5)
    );
    pier.castShadow = true;
    pier.receiveShadow = true;
    outflowGroup.add(pier);
  }

  // Solid concrete portal lintel & rear roof cap bridging left & right piers down to dam core
  const lintelH = headwallTopY - (sluiceBaseY + sluiceHeightM);
  const portalRoofGeo = trackGeo(
    new THREE.BoxGeometry(headwallDepthX, lintelH, sluiceWidthM + 2.0)
  );
  const portalRoof = new THREE.Mesh(portalRoofGeo, concreteDarkMat);
  portalRoof.position.set(
    headwallCenterX,
    sluiceBaseY + sluiceHeightM + lintelH * 0.5,
    dam.z
  );
  portalRoof.castShadow = true;
  portalRoof.receiveShadow = true;
  outflowGroup.add(portalRoof);

  // Submerged concrete stilling-basin sill & deep bedrock apron beneath portal
  const apronH = sluiceBaseY - foundationBottomY;
  const apronGeo = trackGeo(new THREE.BoxGeometry(headwallDepthX + 24.0, apronH, sluiceWidthM + 10.0));
  const apron = new THREE.Mesh(apronGeo, concreteDarkMat);
  apron.position.set(headwallCenterX + 8.0, foundationBottomY + apronH * 0.5, dam.z);
  apron.receiveShadow = true;
  outflowGroup.add(apron);

  // Interior dark culvert baffle strictly tucked inside concrete headwall (never extends outside concrete!)
  const tunnelRecessGeo = trackGeo(
    new THREE.BoxGeometry(headwallDepthX - 10.0, sluiceHeightM - 0.6, sluiceWidthM - 0.6)
  );
  const tunnelRecess = new THREE.Mesh(tunnelRecessGeo, culvertVoidMat);
  tunnelRecess.position.set(headwallCenterX - 1.5, sluiceBaseY + sluiceHeightM * 0.5, dam.z);
  outflowGroup.add(tunnelRecess);

  // Downstream flared concrete tailrace training walls anchored into bedrock canyon walls
  for (const side of [-1, 1]) {
    const trainWallGeo = trackGeo(new THREE.BoxGeometry(36.0, 22.0, 4.4));
    const trainWall = new THREE.Mesh(trainWallGeo, concreteDarkMat);
    trainWall.position.set(
      defaultToeX + 16.0,
      foundationBottomY + 11.0,
      dam.z + side * (sluiceWidthM * 0.5 + 2.6)
    );
    trainWall.rotation.y = side * -0.10;
    trainWall.castShadow = true;
    trainWall.receiveShadow = true;
    outflowGroup.add(trainWall);
  }

  // Granite canyon abutment buttress rock shoulders flanking dam wings so zero gap at ground contact
  for (const side of [-1, 1]) {
    const rockGeo = trackGeo(new THREE.DodecahedronGeometry(26, 1));
    const rockPos = rockGeo.attributes.position;
    for (let vi = 0; vi < rockPos.count; vi++) {
      const vx = rockPos.getX(vi);
      const vy = rockPos.getY(vi);
      const vz = rockPos.getZ(vi);
      const crag =
        1 +
        0.16 * Math.sin(vx * 0.21 + vz * 0.17) +
        0.12 * Math.cos(vy * 0.24 - vx * 0.15);
      rockPos.setXYZ(vi, vx * 1.15 * crag, vy * 1.35 * crag, vz * 1.1 * crag);
    }
    rockGeo.computeVertexNormals();
    const flankRock = new THREE.Mesh(rockGeo, abutmentRockMat);
    flankRock.position.set(
      defaultToeX + 14.0,
      dam.baseBedY + 14.0,
      dam.z + side * 124.0
    );
    flankRock.rotation.y = side * 0.45;
    flankRock.castShadow = true;
    flankRock.receiveShadow = true;
    outflowGroup.add(flankRock);
  }

  // Sliding steel control gate seated inside portal opening
  const sluiceLeafGeo = trackGeo(new THREE.BoxGeometry(2.2, sluiceHeightM, sluiceWidthM - 1.2));
  const sluiceLeaf = new THREE.Mesh(sluiceLeafGeo, darkSteelMat);
  sluiceLeaf.position.set(defaultToeX - 1.5, sluiceBaseY + sluiceHeightM * 0.5, dam.z);
  outflowGroup.add(sluiceLeaf);

  // High-velocity pressurized discharge jet emerging cleanly FROM INSIDE the concrete portal
  // Width strictly narrower than inner training walls (14.4m < 18m) & height strictly below lintel soffit
  const jetStartW = sluiceWidthM - 3.6; // 14.4m fits strictly inside 18.0m portal!
  const sluiceJetGeo = trackGeo(new THREE.PlaneGeometry(jetStartW, 48, 14, 18));
  const sjPos = sluiceJetGeo.attributes.position;
  for (let i = 0; i < sjPos.count; i++) {
    const uX = sjPos.getX(i);
    const vY = sjPos.getY(i);
    const tDown = 0.5 - vY / 48; // 0 inside gate slot -> 1 merged in tailrace channel
    const worldX = defaultToeX - 3.5 + tDown * 50.0;
    const jetExitY = sluiceBaseY + 4.4; // 352.6m (well below 359.4m concrete roof soffit!)
    const worldY =
      jetExitY - Math.pow(tDown, 1.22) * (jetExitY - (DAM_TAILWATER_SURFACE_Y + 0.14));
    const worldZ = dam.z + uX * (0.92 + tDown * 0.24);
    sjPos.setXYZ(i, worldX, worldY, worldZ);
  }
  sluiceJetGeo.computeVertexNormals();

  const sluiceJetMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: DAM_WATER_VERTEX_SHADER,
      fragmentShader: DAM_WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        time: { value: 0 },
        currentSpeed: { value: scenario.baseCurrentMps * 2.2 },
        intensity: { value: 1.0 },
        isOvertop: { value: 0.25 },
        fogColor: { value: new THREE.Color(horizonHex) },
        fogDensity: { value: fogDensity },
      },
    })
  );
  const sluiceJetMesh = new THREE.Mesh(sluiceJetGeo, sluiceJetMat);
  sluiceJetMesh.renderOrder = 4;
  sluiceJetMesh.frustumCulled = false;
  outflowGroup.add(sluiceJetMesh);

  // Tailrace boil & spray mist rising directly where the bottom outlet stream meets the river
  const mistCount = 84;
  const mistGeo = trackGeo(new THREE.BufferGeometry());
  const mistPositions = new Float32Array(mistCount * 3);
  const mistSeeds = new Float32Array(mistCount * 3);
  for (let m = 0; m < mistCount; m++) {
    const angle = (m * 2.399) % (Math.PI * 2);
    const rad = 3 + ((m * 11) % 12);
    mistSeeds[m * 3] = Math.cos(angle) * rad;
    mistSeeds[m * 3 + 1] = ((m * 7) % 100) / 100;
    mistSeeds[m * 3 + 2] = Math.sin(angle) * (rad * 0.95);
    mistPositions[m * 3] = defaultToeX + 26 + mistSeeds[m * 3];
    mistPositions[m * 3 + 1] = DAM_TAILWATER_SURFACE_Y + 0.5 + mistSeeds[m * 3 + 1] * 8;
    mistPositions[m * 3 + 2] = dam.z + mistSeeds[m * 3 + 2];
  }
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xe2f1ff,
      size: 5.2,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  outflowGroup.add(mistPoints);

  return {
    group,
    outflowGroup,
    alignOutflowToDam: (downstreamToeX?: number | null) => {
      outflowGroup.position.x =
        typeof downstreamToeX === 'number' && Number.isFinite(downstreamToeX)
          ? downstreamToeX - defaultToeX
          : 0;
    },
    update: (
      elapsed: number,
      currentSpeed: number,
      overtopIntensity: number,
      sluiceGateOpenPct?: number,
      spillwayGateOpenPct?: number,
      sluiceVelocityMps?: number
    ) => {
      const spFrac =
        spillwayGateOpenPct !== undefined
          ? Math.max(0, Math.min(1, spillwayGateOpenPct / 100.0))
          : 0.0;
      radialGateGroups.forEach((g) => {
        g.rotation.z = -spFrac * 0.52;
      });

      const slFrac =
        sluiceGateOpenPct !== undefined
          ? Math.max(0.12, Math.min(1, sluiceGateOpenPct / 100.0))
          : 0.35;
      // Keep gate leaf recessed cleanly inside concrete headwall even when open
      sluiceLeaf.position.y = sluiceBaseY + sluiceHeightM * 0.45 + slFrac * (sluiceHeightM * 0.42);

      const crestFlowActive = spFrac > 0.03 || overtopIntensity > 0.05;
      spillwayFlowMesh.visible = crestFlowActive;
      if (crestFlowActive) {
        spillwayFlowMat.uniforms.time.value = elapsed;
        spillwayFlowMat.uniforms.currentSpeed.value = currentSpeed + spFrac * 3.5;
        spillwayFlowMat.uniforms.intensity.value = Math.min(
          1.15,
          0.35 + spFrac * 0.8 + overtopIntensity * 0.4
        );
      }

      sluiceJetMesh.visible = true;
      const velFactor = sluiceVelocityMps ? Math.max(1.0, sluiceVelocityMps / 12.0) : 1.6;
      sluiceJetMat.uniforms.time.value = elapsed;
      sluiceJetMat.uniforms.currentSpeed.value = currentSpeed + velFactor * 1.4;
      sluiceJetMat.uniforms.intensity.value = Math.min(1.12, 0.58 + slFrac * 0.48);

      const mistIntensity = Math.min(1.0, 0.22 + slFrac * 0.55 + spFrac * 0.5 + overtopIntensity * 0.8);
      mistPoints.visible = mistIntensity > 0.05;
      if (mistPoints.visible) {
        mistMat.opacity = 0.12 + mistIntensity * 0.24;
        const posAttr = mistGeo.attributes.position as THREE.BufferAttribute;
        for (let m = 0; m < mistCount; m++) {
          const phase = (mistSeeds[m * 3 + 1] + elapsed * (0.28 + mistIntensity * 0.3)) % 1.0;
          posAttr.setY(m, DAM_TAILWATER_SURFACE_Y + 0.4 + phase * (7 + mistIntensity * 8));
          posAttr.setX(m, defaultToeX + 26 + mistSeeds[m * 3] + phase * 12);
        }
        posAttr.needsUpdate = true;
      }

      const showOvertop = overtopIntensity > 0.03;
      overtopMesh.visible = showOvertop;
      if (showOvertop) {
        overtopMat.uniforms.time.value = elapsed;
        overtopMat.uniforms.currentSpeed.value = currentSpeed;
        overtopMat.uniforms.intensity.value = Math.min(1.0, overtopIntensity);
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      concreteTex.map.dispose();
      concreteTex.roughnessMap.dispose();
      concreteTex.bumpMap.dispose();
    },
  };
}
