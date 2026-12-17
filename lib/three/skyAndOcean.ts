import * as THREE from 'three';
import { RiverPoint, TerrainData } from '../terrain/types';
import { SCENE_SCALE } from './terrainMesh';

// ============================================================================
// 1. Atmospheric Sky Dome (Daylight Alpine Rayleigh/Mie + Cirrus Clouds)
// ============================================================================
const SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = `
  precision highp float;
  uniform vec3 uSunDir;
  uniform vec3 uHorizonColor;
  uniform float uTime;
  varying vec3 vWorldDir;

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
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 L = normalize(uSunDir);
    float up = clamp(dir.y, -0.2, 1.0);

    vec3 zenith = vec3(0.018, 0.075, 0.22);
    vec3 midSky = vec3(0.065, 0.20, 0.44);
    vec3 sky = mix(uHorizonColor, midSky, smoothstep(0.0, 0.24, max(0.0, up)));
    sky = mix(sky, zenith, smoothstep(0.22, 0.85, max(0.0, up)));

    if (up < 0.0) {
      sky = mix(uHorizonColor, uHorizonColor * 0.48, clamp(-up * 4.0, 0.0, 1.0));
    }

    float sunDot = max(0.0, dot(dir, L));
    float mieGlow = pow(sunDot, 12.0) * 0.28 + pow(sunDot, 96.0) * 0.50;
    float sunDisc = smoothstep(0.9992, 0.99985, sunDot) * 2.0;
    sky += vec3(1.0, 0.86, 0.65) * (mieGlow + sunDisc) * smoothstep(-0.08, 0.08, dir.y);

    if (dir.y > 0.03) {
      vec2 cloudUv = dir.xz / (dir.y + 0.2) * 1.4 + vec2(uTime * 0.003, uTime * 0.001);
      float cl = fbm(cloudUv);
      float cloudMask = smoothstep(0.54, 0.82, cl) * smoothstep(0.03, 0.20, dir.y) * 0.34;
      vec3 cloudCol = mix(vec3(0.68, 0.79, 0.92), vec3(0.95, 0.90, 0.82), pow(sunDot, 3.0) * 0.45);
      sky = mix(sky, cloudCol, cloudMask);
    }

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function buildAtmosphericSkyDome(
  sunDir: THREE.Vector3,
  horizonHex: number
): { mesh: THREE.Mesh; update: (t: number) => void; dispose: () => void } {
  const geo = new THREE.SphereGeometry(5200, 40, 24);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uHorizonColor: { value: new THREE.Color(horizonHex) },
      uTime: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (t: number) => {
      mat.uniforms.uTime.value = t;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 2. Coastal & Surrounding Bathymetry Ocean Shader
// ============================================================================
const OCEAN_VERT = `
  uniform float uTime;
  uniform float uSeaLevelScene;
  uniform sampler2D uDepthTex;
  uniform vec4 uBounds; // minX, maxX, minZ, maxZ in scene units

  varying vec3 vWorldPos;
  varying float vWaterDepthM;
  varying float vWaveCrest;

  float sampleDepthM(vec2 xz) {
    if (xz.x < uBounds.x || xz.x > uBounds.y || xz.y < uBounds.z || xz.y > uBounds.w) {
      return 38.0;
    }
    vec2 uv = vec2(
      (xz.x - uBounds.x) / (uBounds.y - uBounds.x),
      (xz.y - uBounds.z) / (uBounds.w - uBounds.z)
    );
    float normElev = texture2D(uDepthTex, uv).r;
    float bedYScene = mix(-6.0, 440.0, normElev);
    float depthScene = max(0.0, uSeaLevelScene - bedYScene);
    return depthScene * 10.0;
  }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float depthM = sampleDepthM(wp.xz);
    vWaterDepthM = depthM;

    float ampScale = smoothstep(0.8, 12.0, depthM);
    float w1 = sin(wp.x * 0.085 + wp.z * 0.14 - uTime * 1.45) * 0.16;
    float w2 = cos(wp.x * 0.14 - wp.z * 0.09 - uTime * 1.85) * 0.10;
    float dispY = (w1 + w2) * ampScale;

    wp.y = uSeaLevelScene + dispY;
    vWorldPos = wp.xyz;
    vWaveCrest = clamp((w1 + w2) * 2.4 + 0.35, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = `
  precision highp float;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uHorizonColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying float vWaterDepthM;
  varying float vWaveCrest;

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
    if (vWaterDepthM <= 0.02) discard;

    vec2 p = vWorldPos.xz;
    // Capillary wave normal perturbation
    float nx = cos(p.x * 0.38 + p.y * 0.44 - uTime * 2.1) * 0.08 +
               cos(p.x * 0.92 - p.y * 0.71 - uTime * 2.8) * 0.045;
    float nz = sin(p.y * 0.42 - p.x * 0.31 - uTime * 1.9) * 0.08 +
               sin(p.y * 0.88 + p.x * 0.65 - uTime * 2.6) * 0.045;
    vec3 N = normalize(vec3(nx, 1.0, nz));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 R = reflect(-V, N);

    // Shallow turquoise coast -> deep pelagic ocean blue (linear RGB)
    vec3 shallowTurq = vec3(0.015, 0.24, 0.31);
    vec3 midMarine = vec3(0.008, 0.075, 0.175);
    vec3 deepAbyss = vec3(0.004, 0.025, 0.075);

    vec3 waterBody = mix(shallowTurq, midMarine, smoothstep(0.8, 10.5, vWaterDepthM));
    waterBody = mix(waterBody, deepAbyss, smoothstep(10.5, 32.0, vWaterDepthM));

    // Fresnel sky reflection + crisp solar glitter
    float fresnel = mix(0.05, 0.90, pow(1.0 - max(0.0, dot(N, V)), 4.2));
    vec3 skyRefl = mix(uHorizonColor, vec3(0.055, 0.18, 0.42), clamp(R.y * 1.6, 0.0, 1.0));
    float sunSpec = pow(max(0.0, dot(R, L)), 260.0) * 1.9 + pow(max(0.0, dot(R, L)), 42.0) * 0.12;
    vec3 color = mix(waterBody, skyRefl, fresnel * 0.72) + vec3(1.0, 0.88, 0.72) * sunSpec;

    // Natural breaking surf foam strictly hugging coastal beaches & shoals
    float foamNoise1 = noise(p * 0.24 + vec2(0.0, -uTime * 0.35));
    float foamNoise2 = noise(p * 0.58 + vec2(2.3, -uTime * 0.55));
    float foamPatch = foamNoise1 * 0.65 + foamNoise2 * 0.35;
    float surfBand = pow(0.5 + 0.5 * sin(vWaterDepthM * 2.1 + uTime * 2.0 + foamPatch * 3.2), 2.0);
    float shoreFoam = (1.0 - smoothstep(0.15, 3.6, vWaterDepthM)) * (0.35 + 0.65 * surfBand) * smoothstep(0.28, 0.72, foamPatch);
    color = mix(color, vec3(0.84, 0.91, 0.96), clamp(shoreFoam * 0.95, 0.0, 0.92));

    // Horizon aerial fog fade
    float viewDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
    color = mix(color, uHorizonColor, clamp(fogFactor, 0.0, 1.0));

    float alpha = smoothstep(0.02, 0.65, vWaterDepthM) * 0.95;
    gl_FragColor = vec4(color, alpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface OceanHandle {
  mesh: THREE.Mesh;
  update: (elapsed: number, seaLevelM: number) => void;
  updateDepthTexture: (data: TerrainData) => void;
  dispose: () => void;
}

function bakeDepthTexture(data: TerrainData): THREE.DataTexture {
  const { cols, rows, elevations } = data;
  const bytes = new Uint8Array(cols * rows * 4);
  for (let i = 0; i < cols * rows; i++) {
    const norm = Math.max(0, Math.min(1, (elevations[i] * SCENE_SCALE + 6.0) / 446.0));
    const b = Math.round(norm * 255);
    bytes[i * 4] = b;
    bytes[i * 4 + 1] = b;
    bytes[i * 4 + 2] = b;
    bytes[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export function buildOceanSystem(
  data: TerrainData,
  sunDir: THREE.Vector3,
  horizonHex: number,
  fogDensity: number,
  seaLevelM: number
): OceanHandle {
  let depthTex = bakeDepthTexture(data);
  const wScene = data.widthM * SCENE_SCALE;
  const dScene = data.depthM * SCENE_SCALE;

  // Slightly larger ocean skirt around the 10km x 6km block for seamless coastal horizon
  const geo = new THREE.PlaneGeometry(wScene * 2.4, dScene * 2.4, 140, 110);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, dScene * 0.45);

  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSeaLevelScene: { value: seaLevelM * SCENE_SCALE },
      uSunDir: { value: sunDir.clone().normalize() },
      uHorizonColor: { value: new THREE.Color(horizonHex) },
      uFogDensity: { value: fogDensity },
      uDepthTex: { value: depthTex },
      uBounds: {
        value: new THREE.Vector4(-wScene * 0.5, wScene * 0.5, -dScene * 0.5, dScene * 0.5),
      },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (elapsed: number, nextSeaLevelM: number) => {
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uSeaLevelScene.value = nextSeaLevelM * SCENE_SCALE;
    },
    updateDepthTexture: (nextData: TerrainData) => {
      depthTex.dispose();
      depthTex = bakeDepthTexture(nextData);
      mat.uniforms.uDepthTex.value = depthTex;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      depthTex.dispose();
    },
  };
}

// ============================================================================
// 3. Flowing Mountain River & Tributary Ribbon Mesh
// ============================================================================
const RIVER_VERT = `
  attribute float aFlowProgress;
  attribute float aRapidSlope;
  varying float vFlowProgress;
  varying float vRapidSlope;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vFlowProgress = aFlowProgress;
    vRapidSlope = aRapidSlope;
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const RIVER_FRAG = `
  precision highp float;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uHorizonColor;
  uniform float uFogDensity;

  varying float vFlowProgress;
  varying float vRapidSlope;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    float flowPhase = vFlowProgress * 32.0 - uTime * 3.4;
    float across = abs(vUv.x - 0.5) * 2.0;

    float ripple1 = sin(flowPhase + vUv.x * 9.0) * 0.5 + 0.5;
    float ripple2 = cos(flowPhase * 1.65 - vUv.x * 13.0) * 0.5 + 0.5;
    float streak = ripple1 * 0.6 + ripple2 * 0.4;

    vec3 glacialBlue = vec3(0.035, 0.40, 0.66);
    vec3 valleyTeal = vec3(0.025, 0.31, 0.46);
    vec3 baseCol = mix(glacialBlue, valleyTeal, vFlowProgress);

    // Rapids whitewater foam on steeper upper reaches + bank contact foam
    float rapidFoam = smoothstep(0.42, 0.92, streak * (0.45 + vRapidSlope * 1.15));
    float bankFoam = smoothstep(0.68, 0.98, across) * (0.4 + 0.6 * ripple1);
    float foam = clamp(rapidFoam * 0.68 + bankFoam * 0.55, 0.0, 0.9);

    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 N = normalize(vec3((ripple1 - 0.5) * 0.18, 1.0, (ripple2 - 0.5) * 0.18));
    vec3 R = reflect(-V, N);
    float spec = pow(max(0.0, dot(R, L)), 96.0) * 0.85;

    vec3 color = mix(baseCol, vec3(0.76, 0.91, 0.98), foam) + vec3(1.0, 0.90, 0.74) * spec;

    float viewDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
    color = mix(color, uHorizonColor, clamp(fogFactor, 0.0, 1.0));

    float edgeAlpha = 1.0 - smoothstep(0.75, 1.0, across);
    gl_FragColor = vec4(color, edgeAlpha * 0.92);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildRibbonGeometry(points: RiverPoint[]): THREE.BufferGeometry | null {
  if (points.length < 2) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const flowProg: number[] = [];
  const rapidSlope: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];

    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    // Perpendicular vector in XZ plane
    const nx = -tz / len;
    const nz = tx / len;

    const halfW = p.width * 0.5 * SCENE_SCALE;
    const px = p.x * SCENE_SCALE;
    const py = p.y * SCENE_SCALE + 1.55; // Hover cleanly above carved riverbed without z-fighting
    const pz = p.z * SCENE_SCALE;

    const segDist = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
    const slope = Math.max(0, Math.min(1, Math.abs(prev.y - next.y) / (segDist * 0.35)));
    const prog = i / (points.length - 1);

    positions.push(px - nx * halfW, py, pz - nz * halfW);
    positions.push(px + nx * halfW, py, pz + nz * halfW);

    uvs.push(0, prog);
    uvs.push(1, prog);

    flowProg.push(prog, prog);
    rapidSlope.push(slope, slope);

    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aFlowProgress', new THREE.Float32BufferAttribute(flowProg, 1));
  geo.setAttribute('aRapidSlope', new THREE.Float32BufferAttribute(rapidSlope, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface RiverNetworkHandle {
  group: THREE.Group;
  update: (elapsed: number) => void;
  rebuild: (data: TerrainData) => void;
  dispose: () => void;
}

export function buildRiverNetworkSystem(
  data: TerrainData,
  sunDir: THREE.Vector3,
  horizonHex: number,
  fogDensity: number
): RiverNetworkHandle {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    vertexShader: RIVER_VERT,
    fragmentShader: RIVER_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uHorizonColor: { value: new THREE.Color(horizonHex) },
      uFogDensity: { value: fogDensity },
    },
  });

  const populate = (src: TerrainData) => {
    while (group.children.length > 0) {
      const child = group.children[0] as THREE.Mesh;
      child.geometry.dispose();
      group.remove(child);
    }
    const allPaths = [src.riverPath, ...src.tributaryPaths];
    for (const path of allPaths) {
      const geo = buildRibbonGeometry(path);
      if (geo) {
        const m = new THREE.Mesh(geo, mat);
        m.renderOrder = 2;
        group.add(m);
      }
    }
  };

  populate(data);

  return {
    group,
    update: (elapsed: number) => {
      mat.uniforms.uTime.value = elapsed;
    },
    rebuild: (nextData: TerrainData) => {
      populate(nextData);
    },
    dispose: () => {
      while (group.children.length > 0) {
        const child = group.children[0] as THREE.Mesh;
        child.geometry.dispose();
        group.remove(child);
      }
      mat.dispose();
    },
  };
}
