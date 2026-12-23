import * as THREE from 'three';
import { getRiverConfluencePoint, UNIFIED_WATER_PALETTE } from '../sim/hydrology';
import { ScenarioDefinition } from '../sim/types';
import { canRenderToHalfFloatFBO, isRendererContextLost } from './webglUtils';

// World-space bounds mapped onto the [0..1] GPU heightfield texture
const SIM_WORLD_WIDTH = 130; // [-65 .. +65] along river X
const SIM_WORLD_DEPTH = 76; // [-38 .. +38] across river Z
const SIM_RES = 256;

const ORTHO_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// 1. Evan Wallace dropShader (ripple injection)
const DROP_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D simTex;
  uniform vec2 center;
  uniform float radius;
  uniform float strength;
  varying vec2 vUv;

  const float PI = 3.141592653589793;

  void main() {
    vec4 info = texture2D(simTex, vUv);
    float drop = max(0.0, 1.0 - length(center - vUv) / radius);
    drop = 0.5 - cos(drop * PI) * 0.5;
    info.r += drop * strength;
    gl_FragColor = info;
  }
`;

// 2. Evan Wallace sphereShader (volume-conserving moving body water displacement: USV, swimmer)
const BODY_DISPLACE_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D simTex;
  uniform vec2 oldCenter;
  uniform vec2 newCenter;
  uniform float radius;
  uniform float strength;
  varying vec2 vUv;

  float volumeInBody(vec2 center) {
    vec2 d = (vUv - center) / max(radius, 0.002);
    float distSq = dot(d, d);
    if (distSq >= 1.0) return 0.0;
    return pow(1.0 - distSq, 1.5);
  }

  void main() {
    vec4 info = texture2D(simTex, vUv);
    info.r += (volumeInBody(oldCenter) - volumeInBody(newCenter)) * strength;
    gl_FragColor = info;
  }
`;

// 3. Evan Wallace updateShader (2D wave PDE with river current advection)
const UPDATE_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D simTex;
  uniform vec2 delta;
  uniform float time;
  uniform float currentSpeed;
  varying vec2 vUv;

  void main() {
    vec4 info = texture2D(simTex, vUv);

    vec2 dx = vec2(delta.x, 0.0);
    vec2 dy = vec2(0.0, delta.y);
    float average = (
      texture2D(simTex, vUv - dx).r +
      texture2D(simTex, vUv + dx).r +
      texture2D(simTex, vUv - dy).r +
      texture2D(simTex, vUv + dy).r
    ) * 0.25;

    info.g += (average - info.r) * 1.84;
    info.g *= 0.980;
    info.r += info.g;

    // Coherent downstream river current drift without spiky high-frequency jitter
    float adv = sin(vUv.x * 36.0 - time * (1.8 + currentSpeed * 0.9) + vUv.y * 6.0) * 0.00018;
    info.r = clamp(info.r + adv, -0.22, 0.22);

    gl_FragColor = info;
  }
`;

// 4. Evan Wallace normalShader (computes wave surface slopes into .ba)
const NORMAL_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D simTex;
  uniform vec2 delta;
  varying vec2 vUv;

  void main() {
    vec4 info = texture2D(simTex, vUv);
    float hRight = texture2D(simTex, vec2(vUv.x + delta.x, vUv.y)).r;
    float hUp = texture2D(simTex, vec2(vUv.x, vUv.y + delta.y)).r;
    vec3 dx = vec3(delta.x * 16.0, hRight - info.r, 0.0);
    vec3 dz = vec3(0.0, hUp - info.r, delta.y * 16.0);
    vec3 n = normalize(cross(dz, dx));
    info.ba = n.xz;
    gl_FragColor = info;
  }
`;

// 5. Evan Wallace causticsShader (Snell refraction + dFdx/dFdy differential area focusing onto riverbed)
const CAUSTICS_VERTEX_SHADER = `
  uniform sampler2D heightMap;
  uniform vec3 sunDir;
  uniform float riverHalfWidth;
  uniform float scenarioCurveAmp;
  uniform float scenarioCurveFreq;
  uniform float lakeOutletZ;
  uniform vec2 worldSize;

  varying vec3 vOldPos;
  varying vec3 vNewPos;

  const float IOR_AIR = 1.0;
  const float IOR_WATER = 1.333;

  float channelHalfWidthAt(float x) {
    float naturalVar = 5.5 * sin(x * 0.015) + 2.5 * sin(x * 0.038);
    if (x >= -150.0 && x <= 150.0) {
      return max(riverHalfWidth * 0.80, riverHalfWidth + naturalVar);
    } else if (x < -150.0) {
      float upstreamT = smoothstep(-150.0, -1150.0, x);
      float gorgePinch = smoothstep(-1650.0, -2060.0, x);
      float valleyTarget = riverHalfWidth * (1.0 - 0.56 * upstreamT) + naturalVar * (1.0 - 0.72 * upstreamT);
      return valleyTarget * (1.0 - gorgePinch * 0.25) + 15.0 * gorgePinch * 0.25;
    }
    float estuaryT = smoothstep(150.0, 1150.0, x);
    return riverHalfWidth + estuaryT * estuaryT * 840.0 + naturalVar * 1.4;
  }

  float bedDepth(vec2 xz) {
    float cz = scenarioCurveAmp * sin(xz.x * scenarioCurveFreq);
    if (xz.x < -115.0) {
      cz = mix(cz, lakeOutletZ, smoothstep(-115.0, -2080.0, xz.x));
    } else if (xz.x > 115.0) {
      cz *= (1.0 - smoothstep(115.0, 1150.0, xz.x));
    }
    float norm = abs(xz.y - cz) / channelHalfWidthAt(xz.x);
    if (norm >= 1.0) return 0.12;
    return max(0.12, 3.2 * (1.0 - norm * norm));
  }

  vec3 projectRayToBed(vec3 origin, vec3 ray, float depth) {
    float t = (-depth - origin.y) / min(-0.18, ray.y);
    return origin + ray * t;
  }

  void main() {
    vec2 simUv = uv;
    vec4 info = texture2D(heightMap, simUv);
    vec2 xz = vec2((simUv.x - 0.5) * worldSize.x, (simUv.y - 0.5) * worldSize.y);
    float depth = bedDepth(xz);

    float ny = sqrt(max(0.05, 1.0 - dot(info.ba, info.ba)));
    vec3 normal = normalize(vec3(info.b * 1.4, ny, info.a * 1.4));
    vec3 L = normalize(sunDir);

    vec3 refractedLight = refract(-L, normal, IOR_AIR / IOR_WATER);
    vec3 flatLight = refract(-L, vec3(0.0, 1.0, 0.0), IOR_AIR / IOR_WATER);

    vec3 origin = vec3(xz.x, info.r, xz.y);
    vOldPos = projectRayToBed(origin, flatLight, depth);
    vNewPos = projectRayToBed(origin, refractedLight, depth);

    // Map refracted bed intersection back into [0..1] caustics texture NDC
    vec2 ndc = vec2(vNewPos.x / (worldSize.x * 0.5), vNewPos.z / (worldSize.y * 0.5));
    gl_Position = vec4(ndc, 0.0, 1.0);
  }
`;

const CAUSTICS_FRAGMENT_SHADER = `
  precision highp float;
  varying vec3 vOldPos;
  varying vec3 vNewPos;

  void main() {
    float oldArea = length(dFdx(vOldPos)) * length(dFdy(vOldPos));
    float newArea = length(dFdx(vNewPos)) * length(dFdy(vNewPos));
    float intensity = clamp(oldArea / max(newArea, 1e-5) * 0.24, 0.0, 1.0);
    gl_FragColor = vec4(intensity, intensity, intensity, 1.0);
  }
`;

// 6. Water surface rendering combining evanw/webgl-water Snell refraction + Fresnel + projected caustics + flowing river wavelets
const WATER_SURFACE_VERTEX_SHADER = `
  uniform sampler2D heightMap;
  uniform float time;
  uniform float currentSpeed;
  uniform float waveAmp;
  uniform float confluenceX;
  uniform float floodRise;
  uniform float uSurgeFrontX;
  uniform vec2 worldSize;

  varying vec3 vWorldPos;
  varying vec2 vSimUv;
  varying vec4 vClipPos;

  vec2 worldToSim(vec2 xz) {
    return vec2(
      (xz.x + worldSize.x * 0.5) / worldSize.x,
      (xz.y + worldSize.y * 0.5) / worldSize.y
    );
  }

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vec2 simUv = worldToSim(worldPosition.xz);
    vSimUv = simUv;

    float hSample = 0.0;
    if (simUv.x >= 0.0 && simUv.x <= 1.0 && simUv.y >= 0.0 && simUv.y <= 1.0) {
      hSample = texture2D(heightMap, simUv).r;
    }

    float estuaryCalm = 1.0 - smoothstep(confluenceX - 240.0, confluenceX + 40.0, worldPosition.x);
    float hClamped = clamp(hSample, -0.18, 0.18);
    float swell = waveAmp * 0.65 * estuaryCalm * (
      0.60 * sin(worldPosition.x * 0.24 - time * (1.5 + currentSpeed * 0.55) + worldPosition.z * 0.06) +
      0.40 * cos(worldPosition.z * 0.30 + time * 1.1 - worldPosition.x * 0.10)
    );

    float behindFront = 1.0 - smoothstep(uSurgeFrontX - 65.0, uSurgeFrontX + 18.0, worldPosition.x);
    float boreCrest = exp(-pow((worldPosition.x - uSurgeFrontX) / 28.0, 2.0)) * min(1.4, floodRise * 0.65);
    float floodWaveRipple =
      sin(worldPosition.x * 0.085 - time * 4.2 + worldPosition.z * 0.05) * 0.32 * min(1.0, floodRise);

    worldPosition.y +=
      hClamped * 0.75 * estuaryCalm +
      swell +
      (floodRise * behindFront + boreCrest + floodWaveRipple) * estuaryCalm;
    vWorldPos = worldPosition.xyz;
    vClipPos = projectionMatrix * viewMatrix * worldPosition;
    gl_Position = vClipPos;
  }
`;

const WATER_SURFACE_FRAGMENT_SHADER = `
  precision highp float;

  uniform sampler2D heightMap;
  uniform sampler2D refractionMap;
  uniform sampler2D causticsMap;
  uniform float useRefraction;
  uniform float time;
  uniform float currentSpeed;
  uniform float turbidity;
  uniform float sunGlare;
  uniform float confluenceX;
  uniform float riverHalfWidth;
  uniform float scenarioCurveAmp;
  uniform float scenarioCurveFreq;
  uniform float lakeOutletZ;
  uniform float floodRise;
  uniform float uSurgeFrontX;
  uniform vec3 waterColor;
  uniform vec3 deepColor;
  uniform vec3 shallowColor;
  uniform vec3 sunDir;
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec2 worldSize;

  varying vec3 vWorldPos;
  varying vec2 vSimUv;
  varying vec4 vClipPos;

  const float IOR_AIR = 1.0;
  const float IOR_WATER = 1.333;

  // Smooth directional river wavelets + GPU heightfield normal fusion
  vec3 computeWaterNormal(vec2 xz, vec2 simUv) {
    vec3 simNormal = vec3(0.0, 1.0, 0.0);
    if (simUv.x > 0.01 && simUv.x < 0.99 && simUv.y > 0.01 && simUv.y < 0.99) {
      vec4 info = texture2D(heightMap, simUv);
      simNormal.xz = info.ba * 1.55;
    }

    float flow = time * (1.05 + currentSpeed * 0.55);
    vec2 w = xz + vec2(
      0.38 * sin(xz.y * 0.36 + xz.x * 0.16 - flow * 0.65),
      0.38 * cos(xz.x * 0.30 - xz.y * 0.20 - flow * 0.55)
    );

    float nx = 0.0;
    float nz = 0.0;

    float p1 = dot(w, vec2(0.88, 0.47)) * 0.72 - flow * 1.25;
    float d1 = cos(p1) * 0.024;
    nx += d1 * 0.88; nz += d1 * 0.47;

    float p2 = dot(w, vec2(0.42, -0.90)) * 1.28 - flow * 1.7;
    float d2 = cos(p2) * 0.019;
    nx += d2 * 0.42; nz += d2 * -0.90;

    float p3 = dot(w, vec2(-0.72, 0.69)) * 2.05 - flow * 2.2;
    float d3 = cos(p3) * 0.015;
    nx += d3 * -0.72; nz += d3 * 0.69;

    float p4 = dot(w, vec2(0.94, -0.34)) * 3.10 - flow * 2.8;
    float d4 = cos(p4) * 0.011;
    nx += d4 * 0.94; nz += d4 * -0.34;

    return normalize(vec3(simNormal.x + nx, 1.0, simNormal.z + nz));
  }

  float channelHalfWidthAt(float x) {
    float naturalVar = 5.5 * sin(x * 0.015) + 2.5 * sin(x * 0.038);
    if (x >= -150.0 && x <= 150.0) {
      return max(riverHalfWidth * 0.80, riverHalfWidth + naturalVar);
    } else if (x < -150.0) {
      float upstreamT = smoothstep(-150.0, -1150.0, x);
      float gorgePinch = smoothstep(-1650.0, -2060.0, x);
      float valleyTarget = riverHalfWidth * (1.0 - 0.56 * upstreamT) + naturalVar * (1.0 - 0.72 * upstreamT);
      return valleyTarget * (1.0 - gorgePinch * 0.25) + 15.0 * gorgePinch * 0.25;
    }
    float estuaryT = smoothstep(150.0, 1150.0, x);
    return riverHalfWidth + estuaryT * estuaryT * 840.0 + naturalVar * 1.4;
  }

  float channelDepthAt(vec2 xz) {
    float cz = scenarioCurveAmp * sin(xz.x * scenarioCurveFreq);
    if (xz.x < -115.0) {
      cz = mix(cz, lakeOutletZ, smoothstep(-115.0, -2080.0, xz.x));
    } else if (xz.x > 115.0) {
      cz *= (1.0 - smoothstep(115.0, 1150.0, xz.x));
    }
    float halfW = channelHalfWidthAt(xz.x) + max(0.0, floodRise) * 5.0;
    float norm = abs(xz.y - cz) / halfW;
    if (norm >= 1.0) return 0.0;
    return 3.2 * (1.0 - norm * norm);
  }

  vec3 sampleSkyReflection(vec3 R) {
    float up = clamp(R.y, 0.0, 1.0);
    vec3 midSky = vec3(0.20, 0.42, 0.64);
    vec3 zenithCol = vec3(0.07, 0.19, 0.37);
    vec3 sky = mix(fogColor, midSky, smoothstep(0.0, 0.28, up));
    sky = mix(sky, zenithCol, smoothstep(0.25, 0.85, up));
    return sky;
  }

  void main() {
    float depth = channelDepthAt(vWorldPos.xz);
    if (depth <= 0.002) discard;
    vec3 N = computeWaterNormal(vWorldPos.xz, vSimUv);
    vec3 incomingRay = normalize(vWorldPos - cameraPosition);
    vec3 L = normalize(sunDir);

    // Exact Snell refraction ray through air -> water interface (evanw/webgl-water)
    vec3 refractedRay = refract(incomingRay, N, IOR_AIR / IOR_WATER);
    vec3 reflectedRay = reflect(incomingRay, N);

    // Project refracted ray to bed depth for realistic perspective underwater distortion
    float bedDist = depth / max(0.28, -refractedRay.y);
    vec2 ndc = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
    vec2 refractUv = clamp(ndc + refractedRay.xz * min(0.045, bedDist * 0.014), vec2(0.002), vec2(0.998));

    vec3 bedBase = mix(vec3(0.14, 0.18, 0.17), vec3(0.03, 0.08, 0.12), clamp(depth / 3.2, 0.0, 1.0));
    vec3 refractedScene = bedBase;
    if (useRefraction > 0.5) {
      refractedScene = texture2D(refractionMap, refractUv).rgb;
    }

    // Real-time GPU projected caustics from Evan Wallace dFdx/dFdy focusing buffer
    vec2 bedWorldXZ = vWorldPos.xz + refractedRay.xz * min(2.4, bedDist * 0.45);
    vec2 caustUv = vec2(
      (bedWorldXZ.x + worldSize.x * 0.5) / worldSize.x,
      (bedWorldXZ.y + worldSize.y * 0.5) / worldSize.y
    );
    float gpuCaust = 0.0;
    if (caustUv.x > 0.01 && caustUv.x < 0.99 && caustUv.y > 0.01 && caustUv.y < 0.99) {
      gpuCaust = texture2D(causticsMap, caustUv).r;
    }
    float causticVis = exp(-depth * (0.30 + turbidity * 0.72)) * smoothstep(0.0, 0.28, depth);
    refractedScene += vec3(0.22, 0.46, 0.58) * gpuCaust * causticVis * 0.95;

    // Unified deep sea-lake Beer-Lambert attenuation & depth coloring
    float absorb = 1.0 - exp(-depth * (0.55 + turbidity * 1.15));
    float dNorm = clamp(depth / 3.2, 0.0, 1.0);
    vec3 targetWater = mix(shallowColor, mix(waterColor, deepColor, smoothstep(0.2, 0.95, dNorm)), smoothstep(0.05, 0.55, dNorm));
    vec3 waterBody = mix(
      refractedScene,
      targetWater,
      clamp(max(0.45, absorb), 0.45, 0.96)
    );

    // Smoothly unify estuary palette with coastal ocean deep sea-lake color (no abrupt turquoise jump)
    float estuaryColorT = smoothstep(confluenceX - 280.0, confluenceX + 40.0, vWorldPos.x);
    vec3 oceanTargetCol = mix(waterColor, deepColor, clamp(dNorm * 0.65 + 0.20, 0.0, 1.0));
    waterBody = mix(waterBody, oceanTargetCol, estuaryColorT * 0.85);

    // Fresnel factor + sky reflection + crisp sun specular
    float fresnel = mix(0.16, 0.94, pow(1.0 - max(0.0, dot(N, -incomingRay)), 3.4));
    vec3 skyRefl = sampleSkyReflection(reflectedRay);

    float specTight = pow(max(0.0, dot(reflectedRay, L)), 320.0) * (1.35 + sunGlare * 1.75);
    float specSheen = pow(max(0.0, dot(reflectedRay, L)), 64.0) * (0.05 + sunGlare * 0.10);
    vec3 sunSpec = vec3(1.0, 0.94, 0.82) * (specTight + specSheen);

    vec3 color = mix(waterBody, skyRefl, clamp(fresnel * 0.72, 0.08, 0.82)) + sunSpec;

    // Subtle crest, flood-bore front, & shoreline contact foam (suppressed smoothly across ocean confluence)
    float slope = length(N.xz);
    float crestFoam = smoothstep(0.24, 0.38, slope) * 0.20 * (1.0 - estuaryColorT);
    float shoreNoise = 0.35 + 0.22 * sin(vWorldPos.x * 1.7 + vWorldPos.z * 2.1 - time * 2.0)
                            + 0.15 * cos(vWorldPos.x * 3.1 - vWorldPos.z * 1.4);
    float shoreFoam = (1.0 - smoothstep(0.04, 0.38, depth)) * shoreNoise * step(0.005, depth) * (1.0 - estuaryColorT * 0.88);
    float boreDist = vWorldPos.x - uSurgeFrontX;
    float boreBand = exp(-pow(boreDist / 26.0, 2.0)) * clamp(floodRise * 0.65, 0.0, 1.0);
    float boreNoise = 0.55 + 0.45 * sin(vWorldPos.x * 0.45 - time * 5.2 + vWorldPos.z * 0.65);
    float behindWake = (1.0 - smoothstep(-95.0, 18.0, boreDist)) * smoothstep(0.25, 2.2, floodRise) * 0.26 * shoreNoise;
    float floodFoam = (boreBand * boreNoise * 0.72 + behindWake) * (1.0 - estuaryColorT * 0.85);
    float totalFoam = clamp(crestFoam + shoreFoam * 0.42 + floodFoam, 0.0, 0.82);
    color = mix(color, vec3(0.86, 0.92, 0.97), totalFoam);

    // Match scene FogExp2 seamlessly
    float viewDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * viewDist * viewDist);
    color = mix(color, fogColor, clamp(fogFactor, 0.0, 1.0));

    float edgeAlpha = smoothstep(0.0, 0.22, depth);
    float upstreamJoinAlpha = smoothstep(-520.0, -480.0, vWorldPos.x);
    float oceanMergeAlpha = 1.0 - smoothstep(confluenceX - 180.0, confluenceX + 80.0, vWorldPos.x);
    float baseAlpha = mix(0.86, 0.97, absorb) * edgeAlpha;
    float finalAlpha = baseAlpha * upstreamJoinAlpha * oceanMergeAlpha;
    if (finalAlpha < 0.01) discard;
    gl_FragColor = vec4(color, finalAlpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class RealisticWaterSystem {
  private targetA: THREE.WebGLRenderTarget;
  private targetB: THREE.WebGLRenderTarget;
  private causticsTarget: THREE.WebGLRenderTarget;
  private refractionTarget: THREE.WebGLRenderTarget;
  private simScene: THREE.Scene;
  private simCamera: THREE.OrthographicCamera;
  private simMesh: THREE.Mesh;
  private causticsScene: THREE.Scene;
  private causticsMesh: THREE.Mesh;

  private dropMaterial: THREE.ShaderMaterial;
  private bodyDisplaceMaterial: THREE.ShaderMaterial;
  private updateMaterial: THREE.ShaderMaterial;
  private normalMaterial: THREE.ShaderMaterial;
  private causticsMaterial: THREE.ShaderMaterial;
  public readonly waterMaterial: THREE.ShaderMaterial;
  private readonly refractClipPlanes = [
    new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.12),
  ];

  private pendingDrops: Array<{
    u: number;
    v: number;
    radius: number;
    strength: number;
  }> = [];

  private pendingDisplacements: Array<{
    oldU: number;
    oldV: number;
    newU: number;
    newV: number;
    radius: number;
    strength: number;
  }> = [];

  private simAccumulator = 0;
  private readonly fixedStepDt = 1 / 60;
  private readonly canRunGpuPde: boolean;

  constructor(
    renderer: THREE.WebGLRenderer,
    scenario: ScenarioDefinition,
    horizonHex: number,
    fogDensity: number,
    width: number,
    height: number
  ) {
    this.canRunGpuPde = canRenderToHalfFloatFBO(renderer);

    const rtOpts: THREE.RenderTargetOptions = {
      type: this.canRunGpuPde ? THREE.HalfFloatType : THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.targetA = new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, rtOpts);
    this.targetB = new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, rtOpts);

    this.causticsTarget = new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.refractionTarget = new THREE.WebGLRenderTarget(
      Math.max(256, Math.floor(width * 0.6)),
      Math.max(256, Math.floor(height * 0.6)),
      {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
      }
    );

    this.simScene = new THREE.Scene();
    this.simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    const delta = new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES);

    this.dropMaterial = new THREE.ShaderMaterial({
      vertexShader: ORTHO_VERTEX_SHADER,
      fragmentShader: DROP_FRAGMENT_SHADER,
      uniforms: {
        simTex: { value: null },
        center: { value: new THREE.Vector2(0.5, 0.5) },
        radius: { value: 0.03 },
        strength: { value: 0.03 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.bodyDisplaceMaterial = new THREE.ShaderMaterial({
      vertexShader: ORTHO_VERTEX_SHADER,
      fragmentShader: BODY_DISPLACE_FRAGMENT_SHADER,
      uniforms: {
        simTex: { value: null },
        oldCenter: { value: new THREE.Vector2(0.5, 0.5) },
        newCenter: { value: new THREE.Vector2(0.5, 0.5) },
        radius: { value: 0.03 },
        strength: { value: 0.04 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.updateMaterial = new THREE.ShaderMaterial({
      vertexShader: ORTHO_VERTEX_SHADER,
      fragmentShader: UPDATE_FRAGMENT_SHADER,
      uniforms: {
        simTex: { value: null },
        delta: { value: delta },
        time: { value: 0 },
        currentSpeed: { value: scenario.baseCurrentMps },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.normalMaterial = new THREE.ShaderMaterial({
      vertexShader: ORTHO_VERTEX_SHADER,
      fragmentShader: NORMAL_FRAGMENT_SHADER,
      uniforms: {
        simTex: { value: null },
        delta: { value: delta },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.simMesh = new THREE.Mesh(quadGeo, this.updateMaterial);
    this.simScene.add(this.simMesh);

    const curveAmp =
      scenario.id === 'urban_flood'
        ? 2.5
        : scenario.id === 'mountain_flash'
          ? 4.5
          : 4.0;
    const curveFreq =
      scenario.id === 'urban_flood'
        ? 0.045
        : scenario.id === 'mountain_flash'
          ? 0.065
          : 0.05;

    const sunDir = new THREE.Vector3(34, 38, -26).normalize();

    const lakeOutletZ =
      -120 +
      (scenario.id === 'mountain_flash'
        ? 40
        : scenario.id === 'urban_flood'
          ? -30
          : scenario.id === 'coastal_island_surge'
            ? 15
            : 0);

    this.causticsScene = new THREE.Scene();
    const causticsGeo = new THREE.PlaneGeometry(2, 2, 112, 64);
    this.causticsMaterial = new THREE.ShaderMaterial({
      vertexShader: CAUSTICS_VERTEX_SHADER,
      fragmentShader: CAUSTICS_FRAGMENT_SHADER,
      uniforms: {
        heightMap: { value: this.targetA.texture },
        sunDir: { value: sunDir },
        riverHalfWidth: { value: scenario.riverHalfWidth },
        scenarioCurveAmp: { value: curveAmp },
        scenarioCurveFreq: { value: curveFreq },
        lakeOutletZ: { value: lakeOutletZ },
        worldSize: { value: new THREE.Vector2(SIM_WORLD_WIDTH, SIM_WORLD_DEPTH) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.causticsMesh = new THREE.Mesh(causticsGeo, this.causticsMaterial);
    this.causticsScene.add(this.causticsMesh);

    const baseCol = new THREE.Color(...UNIFIED_WATER_PALETTE.midRgb);
    const deepCol = new THREE.Color(...UNIFIED_WATER_PALETTE.deepRgb);
    const shallowCol = new THREE.Color(...UNIFIED_WATER_PALETTE.shallowRgb);
    const confluence = getRiverConfluencePoint(scenario);

    this.waterMaterial = new THREE.ShaderMaterial({
      vertexShader: WATER_SURFACE_VERTEX_SHADER,
      fragmentShader: WATER_SURFACE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: true,
      uniforms: {
        heightMap: { value: this.targetA.texture },
        refractionMap: { value: this.refractionTarget.texture },
        causticsMap: { value: this.causticsTarget.texture },
        useRefraction: { value: 1.0 },
        time: { value: 0 },
        currentSpeed: { value: scenario.baseCurrentMps },
        waveAmp: { value: scenario.baseWaveAmplitudeM },
        turbidity: { value: 0.35 },
        sunGlare: { value: 0.25 },
        confluenceX: { value: confluence.coastX },
        riverHalfWidth: { value: scenario.riverHalfWidth },
        scenarioCurveAmp: { value: curveAmp },
        scenarioCurveFreq: { value: curveFreq },
        lakeOutletZ: { value: lakeOutletZ },
        waterColor: { value: baseCol },
        deepColor: { value: deepCol },
        shallowColor: { value: shallowCol },
        sunDir: { value: sunDir },
        fogColor: { value: new THREE.Color(horizonHex) },
        fogDensity: { value: fogDensity },
        floodRise: { value: 0 },
        uSurgeFrontX: { value: 9999.0 },
        worldSize: { value: new THREE.Vector2(SIM_WORLD_WIDTH, SIM_WORLD_DEPTH) },
      },
    });
  }

  public get currentHeightMap(): THREE.Texture {
    return this.targetA.texture;
  }

  private worldToSimU(worldX: number): number {
    return (worldX + SIM_WORLD_WIDTH * 0.5) / SIM_WORLD_WIDTH;
  }

  private worldToSimV(worldZ: number): number {
    return (worldZ + SIM_WORLD_DEPTH * 0.5) / SIM_WORLD_DEPTH;
  }

  public addDrop(worldX: number, worldZ: number, radius = 0.03, strength = 0.03) {
    const u = this.worldToSimU(worldX);
    const v = this.worldToSimV(worldZ);
    if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) return;
    if (this.pendingDrops.length < 16) {
      this.pendingDrops.push({ u, v, radius, strength });
    }
  }

  // Evan Wallace moveSphere equivalent: displaces water volume along moving USV hull / swimmer path
  public moveDisplacingBody(
    oldX: number,
    oldZ: number,
    newX: number,
    newZ: number,
    radius = 0.025,
    strength = 0.035
  ) {
    const newU = this.worldToSimU(newX);
    const newV = this.worldToSimV(newZ);
    if (newU < 0.02 || newU > 0.98 || newV < 0.02 || newV > 0.98) return;
    const oldU = this.worldToSimU(oldX);
    const oldV = this.worldToSimV(oldZ);
    if (Math.hypot(newU - oldU, newV - oldV) < 0.0004) return;
    if (this.pendingDisplacements.length < 8) {
      this.pendingDisplacements.push({
        oldU,
        oldV,
        newU,
        newV,
        radius,
        strength,
      });
    }
  }

  private swapTargets() {
    const tmp = this.targetA;
    this.targetA = this.targetB;
    this.targetB = tmp;
  }

  public step(
    renderer: THREE.WebGLRenderer,
    elapsed: number,
    currentSpeed: number,
    turbidity: number,
    sunGlare: number,
    floodRise = 0,
    dt = 1 / 60,
    enableCaustics = true
  ) {
    this.waterMaterial.uniforms.floodRise.value = floodRise;

    if (this.canRunGpuPde && !isRendererContextLost(renderer)) {
      const prevTarget = renderer.getRenderTarget();
      let steppedWavePde = false;

      try {
        // 1. Volume-conserving body displacement (USV hull, swimmer)
        if (this.pendingDisplacements.length > 0) {
          this.simMesh.material = this.bodyDisplaceMaterial;
          for (const disp of this.pendingDisplacements) {
            this.bodyDisplaceMaterial.uniforms.simTex.value = this.targetA.texture;
            this.bodyDisplaceMaterial.uniforms.oldCenter.value.set(disp.oldU, disp.oldV);
            this.bodyDisplaceMaterial.uniforms.newCenter.value.set(disp.newU, disp.newV);
            this.bodyDisplaceMaterial.uniforms.radius.value = disp.radius;
            this.bodyDisplaceMaterial.uniforms.strength.value = disp.strength;
            renderer.setRenderTarget(this.targetB);
            renderer.render(this.simScene, this.simCamera);
            this.swapTargets();
          }
          this.pendingDisplacements.length = 0;
          steppedWavePde = true;
        }

        // 2. Inject point ripple drops (clicks, splashes, debris turbulence)
        if (this.pendingDrops.length > 0) {
          this.simMesh.material = this.dropMaterial;
          for (const drop of this.pendingDrops) {
            this.dropMaterial.uniforms.simTex.value = this.targetA.texture;
            this.dropMaterial.uniforms.center.value.set(drop.u, drop.v);
            this.dropMaterial.uniforms.radius.value = drop.radius;
            this.dropMaterial.uniforms.strength.value = drop.strength;
            renderer.setRenderTarget(this.targetB);
            renderer.render(this.simScene, this.simCamera);
            this.swapTargets();
          }
          this.pendingDrops.length = 0;
          steppedWavePde = true;
        }

        // 3. Fixed-timestep shallow-water wave equation (FPS-independent speed & damping)
        const clampedDt = Math.min(0.08, Math.max(0.001, dt));
        this.simAccumulator += clampedDt;
        let substeps = 0;
        while (this.simAccumulator >= this.fixedStepDt && substeps < 3) {
          this.simAccumulator -= this.fixedStepDt;
          substeps++;
          steppedWavePde = true;

          this.simMesh.material = this.updateMaterial;
          this.updateMaterial.uniforms.simTex.value = this.targetA.texture;
          this.updateMaterial.uniforms.time.value = elapsed;
          this.updateMaterial.uniforms.currentSpeed.value = currentSpeed;
          renderer.setRenderTarget(this.targetB);
          renderer.render(this.simScene, this.simCamera);
          this.swapTargets();
        }
        if (this.simAccumulator > this.fixedStepDt * 3) {
          this.simAccumulator = 0;
        }

        if (steppedWavePde) {
          // 4. Compute wave normals into .ba
          this.simMesh.material = this.normalMaterial;
          this.normalMaterial.uniforms.simTex.value = this.targetA.texture;
          renderer.setRenderTarget(this.targetB);
          renderer.render(this.simScene, this.simCamera);
          this.swapTargets();

          // 5. Render Evan Wallace dFdx/dFdy refracted caustics map onto riverbed (only when camera is nearby)
          if (enableCaustics) {
            this.causticsMaterial.uniforms.heightMap.value = this.targetA.texture;
            renderer.setRenderTarget(this.causticsTarget);
            renderer.clearColor();
            renderer.render(this.causticsScene, this.simCamera);
          }
        }
      } finally {
        renderer.setRenderTarget(prevTarget);
      }
    } else {
      this.pendingDisplacements.length = 0;
      this.pendingDrops.length = 0;
    }

    // Update water surface uniforms
    const u = this.waterMaterial.uniforms;
    u.heightMap.value = this.targetA.texture;
    u.time.value = elapsed;
    u.currentSpeed.value = currentSpeed;
    u.turbidity.value = turbidity;
    u.sunGlare.value = sunGlare;
  }

  public renderRefraction(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    waterMesh: THREE.Mesh
  ) {
    if (isRendererContextLost(renderer)) return;
    const prevTarget = renderer.getRenderTarget();
    const prevClips = renderer.clippingPlanes;
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    waterMesh.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.clippingPlanes = this.refractClipPlanes;
    try {
      renderer.setRenderTarget(this.refractionTarget);
      renderer.render(scene, camera);
      this.waterMaterial.uniforms.useRefraction.value = 1.0;
    } finally {
      renderer.clippingPlanes = prevClips;
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
      waterMesh.visible = true;
    }
  }

  public setRefractionEnabled(enabled: boolean) {
    this.waterMaterial.uniforms.useRefraction.value = enabled ? 1.0 : 0.0;
  }

  public setFloodWave(floodRise: number, surgeFrontX: number | null) {
    this.waterMaterial.uniforms.floodRise.value = floodRise;
    this.waterMaterial.uniforms.uSurgeFrontX.value = surgeFrontX ?? 9999.0;
  }

  public resize(width: number, height: number) {
    const nextW = Math.max(256, Math.floor(width * 0.6));
    const nextH = Math.max(256, Math.floor(height * 0.6));
    if (this.refractionTarget.width !== nextW || this.refractionTarget.height !== nextH) {
      this.refractionTarget.setSize(nextW, nextH);
    }
  }

  public dispose() {
    this.targetA.dispose();
    this.targetB.dispose();
    this.causticsTarget.dispose();
    this.refractionTarget.dispose();
    this.simMesh.geometry.dispose();
    this.causticsMesh.geometry.dispose();
    this.dropMaterial.dispose();
    this.bodyDisplaceMaterial.dispose();
    this.updateMaterial.dispose();
    this.normalMaterial.dispose();
    this.causticsMaterial.dispose();
    this.waterMaterial.dispose();
  }
}
