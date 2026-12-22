import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  groundHeightAt,
  isInsideDamClearance,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from '../sim/hydrology';
import {
  BasinVegetationPlan,
  generateBasinVegetationPlan,
  generateHeroWorldTrees,
  HERO_TREES_PER_SPECIES,
  selectChunkLodTier,
  WOODY_STRIDE,
} from '../sim/vegetation';
import { ScenarioDefinition } from '../sim/types';
import { isInsideUrbanOrCoastalInfrastructure } from '../sim/worldInfrastructure';

// Deterministic PRNG (Mulberry32) so procedural trees, rocks, and flora never flicker across reloads
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

export interface WindUniforms {
  uTime: { value: number };
  uWindSpeed: { value: number };
  uWindDir: { value: THREE.Vector2 };
}

// Cohesive world-space directional wind wave projected into each instance's local basis
function attachWindShader(
  material: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  swayScale: number,
  heightThreshold = 0.05
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindSpeed = wind.uWindSpeed;
    shader.uniforms.uWindDir = wind.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindSpeed;
        uniform vec2 uWindDir;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 windWorldMat = modelMatrix;
        #ifdef USE_INSTANCING
          windWorldMat = windWorldMat * instanceMatrix;
        #endif
        vec4 instWorldPos = windWorldMat * vec4(transformed, 1.0);
        float hMask = max(0.0, transformed.y - ${heightThreshold.toFixed(3)});
        float alongWind = dot(instWorldPos.xz, uWindDir);
        float acrossWind = dot(instWorldPos.xz, vec2(-uWindDir.y, uWindDir.x));
        float waveRate = 1.55 + uWindSpeed * 0.30;
        float mainWave = sin(alongWind * 0.048 - uWindTime * waveRate + acrossWind * 0.015);
        float gustHarmonic = sin(alongWind * 0.11 - uWindTime * (waveRate * 1.48) + 0.9) * 0.34;
        float windMag = ${swayScale.toFixed(4)} * (0.48 + uWindSpeed * 0.24) * hMask;
        float worldSway = (0.36 + mainWave * 0.64 + gustHarmonic) * windMag;
        vec3 wDelta = vec3(uWindDir.x, 0.0, uWindDir.y) * worldSway;
        vec3 wC0 = windWorldMat[0].xyz;
        vec3 wC1 = windWorldMat[1].xyz;
        vec3 wC2 = windWorldMat[2].xyz;
        transformed.x += dot(wDelta, wC0) / max(0.0001, dot(wC0, wC0));
        transformed.y += dot(wDelta, wC1) / max(0.0001, dot(wC1, wC1));
        transformed.z += dot(wDelta, wC2) / max(0.0001, dot(wC2, wC2));`
      );
  };
  material.customProgramCacheKey = () =>
    `dir-wind-v2-${swayScale.toFixed(3)}-${heightThreshold.toFixed(2)}`;
}

// FluffyTree + LUMEN-PS volumetric foliage shader with synchronized directional wind wave
function attachFluffyFoliageShader(
  material: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  swayScale: number,
  crownBaseY: number,
  crownSpanY: number
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindSpeed = wind.uWindSpeed;
    shader.uniforms.uWindDir = wind.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindSpeed;
        uniform vec2 uWindDir;
        varying float vFluffyHeight;
        varying vec3 vLeafWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFluffyHeight = clamp((transformed.y - ${crownBaseY.toFixed(2)}) / ${Math.max(0.5, crownSpanY).toFixed(2)}, 0.0, 1.0);
        mat4 fWorldMat = modelMatrix;
        #ifdef USE_INSTANCING
          fWorldMat = fWorldMat * instanceMatrix;
        #endif
        vec4 fInstPos = fWorldMat * vec4(transformed, 1.0);
        vLeafWorldPos = fInstPos.xyz;
        float fhMask = max(0.0, transformed.y - 0.35);
        float fAlong = dot(fInstPos.xz, uWindDir);
        float fAcross = dot(fInstPos.xz, vec2(-uWindDir.y, uWindDir.x));
        float fRate = 1.55 + uWindSpeed * 0.30;
        float fWave = sin(fAlong * 0.048 - uWindTime * fRate + fAcross * 0.015);
        float fSurge = sin(fAlong * 0.11 - uWindTime * (fRate * 1.48) + 0.9) * 0.34;
        float fRip = sin(fAlong * 0.28 - uWindTime * (fRate * 1.9)) * 0.10;
        float fAmp = ${swayScale.toFixed(4)} * (0.48 + uWindSpeed * 0.24) * fhMask;
        float fSway = (0.36 + fWave * 0.64 + fSurge + fRip) * fAmp;
        vec3 fwDelta = vec3(uWindDir.x, 0.0, uWindDir.y) * fSway;
        vec3 fc0 = fWorldMat[0].xyz;
        vec3 fc1 = fWorldMat[1].xyz;
        vec3 fc2 = fWorldMat[2].xyz;
        transformed.x += dot(fwDelta, fc0) / max(0.0001, dot(fc0, fc0));
        transformed.y += dot(fwDelta, fc1) / max(0.0001, dot(fc1, fc1));
        transformed.z += dot(fwDelta, fc2) / max(0.0001, dot(fc2, fc2));`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vFluffyHeight;
        varying vec3 vLeafWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // FluffyTree sunlit crown crest vs soft inner canopy shading
        float canopyRamp = smoothstep(0.05, 0.95, vFluffyHeight);
        vec3 warmCrownTint = mix(vec3(0.76, 0.84, 0.78), vec3(1.16, 1.18, 0.96), canopyRamp);
        diffuseColor.rgb *= warmCrownTint;

        // LUMEN-PS physical leaf translucency / chlorophyll subsurface scattering
        vec3 sunDir = normalize(vec3(0.52, 0.76, -0.38));
        vec3 vDir = normalize(cameraPosition - vLeafWorldPos);
        float backScatter = max(0.0, dot(-sunDir, vDir));
        vec3 transGlow = vec3(0.92, 1.15, 0.42) * pow(backScatter, 2.7) * 0.42;
        diffuseColor.rgb += diffuseColor.rgb * transGlow;`
      );
  };
  material.customProgramCacheKey = () =>
    `fluffy-dir-wind-v2-${swayScale.toFixed(3)}-${crownBaseY.toFixed(1)}`;
}

// Derive a tangent-space normal map from a grayscale height canvas (Sobel gradient)
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const dst = outCtx.createImageData(w, h);

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const len = Math.hypot(dx, dy, nz) || 1;

      const idx = (y * w + x) * 4;
      dst.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      dst.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      dst.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst.data[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

// ============================================================================
// 1. PBR Soil, Loam, Gravel & Meadow Ground Maps
// ============================================================================
export interface SoilTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = px - x0;
  const fy = py - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const hash = (ix: number, iy: number) => {
    const h = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
    return h - Math.floor(h);
  };

  const n00 = hash(x0, y0);
  const n10 = hash(x1, y0);
  const n01 = hash(x0, y1);
  const n11 = hash(x1, y1);
  return (n00 * (1 - ux) + n10 * ux) * (1 - uy) + (n01 * (1 - ux) + n11 * ux) * uy;
}

export function createRealisticSoilTextures(
  baseHex: string,
  anisotropy: number
): SoilTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hCtx = heightCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const soilWarm = new THREE.Color(0x635542);
  const meadowGreen = base.clone().lerp(new THREE.Color(0x566b43), 0.55);

  const cImg = cCtx.createImageData(size, size);
  const hImg = hCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const o1 = tileableValueNoise(nx * 6, ny * 6, 6, 1.1);
      const o2 = tileableValueNoise(nx * 14, ny * 14, 14, 2.7);
      const o3 = tileableValueNoise(nx * 32, ny * 32, 32, 4.3);
      const o4 = tileableValueNoise(nx * 64, ny * 64, 64, 8.9);
      const fbm = o1 * 0.44 + o2 * 0.28 + o3 * 0.18 + o4 * 0.1;

      const idx = (y * size + x) * 4;
      const soilMask = Math.max(0, Math.min(1, (fbm - 0.36) * 2.1));
      const shade = 0.8 + o3 * 0.24 + o4 * 0.12;
      const r = (soilWarm.r * (1 - soilMask) + meadowGreen.r * soilMask) * shade;
      const g = (soilWarm.g * (1 - soilMask) + meadowGreen.g * soilMask) * shade;
      const b = (soilWarm.b * (1 - soilMask) + meadowGreen.b * soilMask) * shade;

      cImg.data[idx] = Math.min(255, Math.round(r * 255));
      cImg.data[idx + 1] = Math.min(255, Math.round(g * 255));
      cImg.data[idx + 2] = Math.min(255, Math.round(b * 255));
      cImg.data[idx + 3] = 255;

      const hByte = Math.max(0, Math.min(255, Math.round((o2 * 0.45 + o3 * 0.35 + o4 * 0.2) * 255)));
      hImg.data[idx] = hByte;
      hImg.data[idx + 1] = hByte;
      hImg.data[idx + 2] = hByte;
      hImg.data[idx + 3] = 255;

      const rByte = Math.max(165, Math.min(248, Math.round(238 - fbm * 52)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const rng = createRng(90210);
  for (let i = 0; i < 850; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const rad = randRange(rng, 1.0, 2.8);
    const kind = rng();
    if (kind < 0.42) {
      cCtx.fillStyle = 'rgba(76, 65, 52, 0.28)';
      hCtx.fillStyle = 'rgba(205, 205, 205, 0.35)';
    } else if (kind < 0.76) {
      cCtx.fillStyle = 'rgba(136, 126, 108, 0.24)';
      hCtx.fillStyle = 'rgba(232, 232, 232, 0.42)';
    } else {
      cCtx.fillStyle = 'rgba(84, 114, 58, 0.26)';
      hCtx.fillStyle = 'rgba(165, 165, 165, 0.28)';
    }
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();

    hCtx.beginPath();
    hCtx.arc(px, py, rad, 0, Math.PI * 2);
    hCtx.fill();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(18, 18);
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.75, 18, 18);
  normalMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(18, 18);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

// ============================================================================
// 2. EZ-Tree Bark + FluffyTree Puff Leaf + Nanites LOD2 Impostor Atlas Textures
// ============================================================================
export function createBarkTexturePair(
  species: 'oak' | 'pine' | 'willow',
  anisotropy = 4
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const cCtx = cCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = w;
  hCanvas.height = h;
  const hCtx = hCanvas.getContext('2d')!;

  const cImg = cCtx.createImageData(w, h);
  const hImg = hCtx.createImageData(w, h);

  const palette =
    species === 'pine'
      ? { r: 108, g: 76, b: 56 }
      : species === 'willow'
        ? { r: 112, g: 98, b: 82 }
        : { r: 98, g: 82, b: 64 };

  for (let y = 0; y < h; y++) {
    const ty = (y / h) * Math.PI * 2;
    for (let x = 0; x < w; x++) {
      const tx = (x / w) * Math.PI * 2;
      const furrow =
        0.5 +
        0.3 * Math.sin(tx * 12 + Math.sin(ty * 2) * 1.4) +
        0.16 * Math.cos(tx * 24 - ty * 3) +
        (species === 'pine' ? 0.14 * Math.sin(ty * 10 + Math.cos(tx * 6)) : 0);
      const ridge = Math.max(0, Math.min(1, furrow));
      const grain = Math.abs(Math.sin(x * 19.3 + y * 7.1) * 4375.5) % 1;
      const val = ridge * 0.8 + grain * 0.2;

      const idx = (y * w + x) * 4;
      const tone = 0.52 + val * 0.72;
      cImg.data[idx] = Math.min(255, Math.round(palette.r * tone));
      cImg.data[idx + 1] = Math.min(255, Math.round(palette.g * tone));
      cImg.data[idx + 2] = Math.min(255, Math.round(palette.b * tone));
      cImg.data[idx + 3] = 255;

      const hByte = Math.max(0, Math.min(255, Math.round(val * 255)));
      hImg.data[idx] = hByte;
      hImg.data[idx + 1] = hByte;
      hImg.data[idx + 2] = hByte;
      hImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 2.8, 1, 1);
  normalMap.anisotropy = anisotropy;

  return { map, normalMap };
}

// FluffyTree-style scalloped volumetric leaf rosette & EZ-Tree pine needle spray texture
function createFluffyLeafTexture(
  kind: 'broadleaf' | 'pine' | 'shrub',
  anisotropy: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const rng = createRng(kind === 'pine' ? 401 : kind === 'shrub' ? 777 : 133);

  if (kind === 'pine') {
    ctx.strokeStyle = '#4e3b28';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.96);
    ctx.quadraticCurveTo(size * 0.48, size * 0.52, size * 0.5, size * 0.14);
    ctx.stroke();

    for (let i = 0; i < 125; i++) {
      const cy = randRange(rng, size * 0.12, size * 0.88);
      const cx = size * 0.5 + randRange(rng, -58, 58) * (1 - cy / (size * 1.35));
      const ang = randRange(rng, -Math.PI * 0.92, -Math.PI * 0.08);
      const len = randRange(rng, 28, 54);
      const light = randRange(rng, 0.82, 1.34);
      ctx.strokeStyle = `rgb(${Math.round(52 * light)}, ${Math.round(108 * light)}, ${Math.round(58 * light)})`;
      ctx.lineWidth = randRange(rng, 2.8, 4.5);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      ctx.stroke();
    }
  } else {
    // FluffyTree radial pillowy leaf rosette (dark warm core + airy scalloped outer leaf clusters)
    const leafCount = kind === 'shrub' ? 46 : 48;
    for (let i = 0; i < leafCount; i++) {
      const radialT = Math.pow(rng(), 0.72);
      const angle = randRange(rng, 0, Math.PI * 2);
      const dist = radialT * size * 0.36;
      const lx = size * 0.5 + Math.cos(angle) * dist;
      const ly = size * 0.5 + Math.sin(angle) * dist;
      const lw = randRange(rng, 28, 46);
      const lh = randRange(rng, 18, 28);
      const rot = angle + randRange(rng, -0.55, 0.55);

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);

      // Soft Fluffy gradient: deeper muted greens inside the puff, brighter sunlit tips outside
      const shade = (0.72 + radialT * 0.44) * randRange(rng, 0.88, 1.15);
      const r = Math.min(255, Math.round((kind === 'shrub' ? 104 : 92) * shade));
      const g = Math.min(255, Math.round((kind === 'shrub' ? 156 : 148) * shade));
      const b = Math.min(255, Math.round((kind === 'shrub' ? 66 : 62) * shade));

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(-lw * 0.5, 0);
      ctx.quadraticCurveTo(0, -lh, lw * 0.5, 0);
      ctx.quadraticCurveTo(0, lh, -lw * 0.5, 0);
      ctx.fill();

      ctx.strokeStyle = 'rgba(205, 240, 152, 0.36)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-lw * 0.4, 0);
      ctx.lineTo(lw * 0.4, 0);
      ctx.stroke();

      ctx.restore();
    }

    if (kind === 'shrub') {
      for (let f = 0; f < 7; f++) {
        const fx = randRange(rng, size * 0.24, size * 0.76);
        const fy = randRange(rng, size * 0.22, size * 0.76);
        ctx.fillStyle = f % 2 === 0 ? '#eab308' : '#fef3c7';
        ctx.beginPath();
        ctx.arc(fx, fy, randRange(rng, 3.6, 5.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

// ============================================================================
// 3. EZ-Tree Branch + FluffyTree Spherized-Normal Leaf Puff Geometry Generator
// ============================================================================
interface EzTreeSpec {
  seed: number;
  levels: number;
  trunkLength: number;
  trunkRadius: number;
  taper: number;
  gnarliness: number;
  branchAngle: number;
  childrenCount: number[];
  leafSize: number;
  leafCardsPerTip: number;
  droop: number;
  fluffyPuffs?: boolean;
}

interface BranchSection {
  origin: THREE.Vector3;
  orientation: THREE.Euler;
  radius: number;
}

function buildEzTreeGeometries(spec: EzTreeSpec): {
  barkGeometry: THREE.BufferGeometry;
  leafGeometry: THREE.BufferGeometry;
  crownBaseY: number;
  crownTopY: number;
} {
  const rng = createRng(spec.seed);
  const barkGeos: THREE.BufferGeometry[] = [];
  const leafGeos: THREE.BufferGeometry[] = [];
  const puffTips: THREE.Vector3[] = [];

  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  function addCrossedLeafCluster(tipPos: THREE.Vector3, dir: THREE.Vector3, size: number) {
    const cards = spec.fluffyPuffs ? 3 : 2;
    const rotY = rng() * Math.PI * 2;
    const rotX = (rng() - 0.5) * 0.85;
    const rotZ = (rng() - 0.5) * 0.85;

    const px = tipPos.x + dir.x * size * 0.14 + (rng() - 0.5) * size * 0.38;
    const py = tipPos.y + dir.y * size * 0.14 + (rng() - 0.5) * size * 0.26;
    const pz = tipPos.z + dir.z * size * 0.14 + (rng() - 0.5) * size * 0.38;

    for (let c = 0; c < cards; c++) {
      const card = new THREE.PlaneGeometry(size, size);
      if (c === 1) card.rotateY(Math.PI * 0.5);
      else if (c === 2) card.rotateX(Math.PI * 0.38);

      card.rotateX(rotX);
      card.rotateZ(rotZ);
      card.rotateY(rotY);
      card.translate(px, py, pz);
      leafGeos.push(card);
    }
    puffTips.push(new THREE.Vector3(px, py, pz));
  }

  function buildBranch(
    origin: THREE.Vector3,
    orientation: THREE.Euler,
    length: number,
    radius: number,
    level: number
  ) {
    const radialSegments = level === 0 ? 8 : level === 1 ? 6 : 5;
    const sectionCount = level === 0 ? 7 : 5;
    const sections: BranchSection[] = [];

    const curOrigin = origin.clone();
    const curEuler = orientation.clone();
    const sectionLength = length / sectionCount;

    for (let i = 0; i <= sectionCount; i++) {
      const t = i / sectionCount;
      const flare = level === 0 && t < 0.22 ? 1 + (1 - t / 0.22) * 0.36 : 1;
      const r = Math.max(0.025, radius * (1 - spec.taper * t) * flare);

      sections.push({
        origin: curOrigin.clone(),
        orientation: curEuler.clone(),
        radius: r,
      });

      q.setFromEuler(curEuler);
      v.copy(up).applyQuaternion(q);
      curOrigin.addScaledVector(v, sectionLength);

      const gnarl = spec.gnarliness * (level + 1) * 0.45;
      curEuler.x += (rng() - 0.5) * gnarl + spec.droop * (level > 0 ? 0.08 : 0);
      curEuler.z += (rng() - 0.5) * gnarl;
      curEuler.y += (rng() - 0.5) * gnarl * 0.35;
    }

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let s = 0; s < sections.length; s++) {
      const sec = sections[s];
      q.setFromEuler(sec.orientation);
      const vCoord = (s / sectionCount) * (level === 0 ? 3.0 : 1.5);

      for (let j = 0; j <= radialSegments; j++) {
        const theta = (j / radialSegments) * Math.PI * 2;
        const nLocal = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)).applyQuaternion(q);
        const p = sec.origin.clone().addScaledVector(nLocal, sec.radius);
        positions.push(p.x, p.y, p.z);
        normals.push(nLocal.x, nLocal.y, nLocal.z);
        uvs.push(j / radialSegments, vCoord);
      }
    }

    const ringStride = radialSegments + 1;
    for (let s = 0; s < sections.length - 1; s++) {
      for (let j = 0; j < radialSegments; j++) {
        const a = s * ringStride + j;
        const b = a + 1;
        const c = a + ringStride;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const branchGeo = new THREE.BufferGeometry();
    branchGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    branchGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    branchGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    branchGeo.setIndex(indices);
    barkGeos.push(branchGeo);

    if (level < spec.levels) {
      const count = spec.childrenCount[level] ?? 3;
      const startFraction = level === 0 ? 0.34 : 0.25;
      for (let c = 0; c < count; c++) {
        const frac = startFraction + ((c + 0.5) / count) * (0.96 - startFraction);
        const sIdx = Math.min(sections.length - 1, Math.floor(frac * sectionCount));
        const parentSec = sections[sIdx];

        const radialAng = c * 2.39996 + rng() * 0.45;
        const tilt = spec.branchAngle * randRange(rng, 0.78, 1.18);

        const childQ = new THREE.Quaternion().setFromEuler(parentSec.orientation);
        const spinQ = new THREE.Quaternion().setFromAxisAngle(up, radialAng);
        const tiltQ = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(1, 0, 0),
          tilt
        );
        childQ.multiply(spinQ).multiply(tiltQ);
        const childEuler = new THREE.Euler().setFromQuaternion(childQ);

        const childLen = length * randRange(rng, 0.56, 0.74) * (1 - frac * 0.28);
        const childRad = parentSec.radius * randRange(rng, 0.52, 0.68);
        buildBranch(parentSec.origin, childEuler, childLen, childRad, level + 1);
      }
    }

    if (level >= spec.levels - 1) {
      const tip = sections[sections.length - 1];
      const mid = sections[Math.max(1, Math.floor(sections.length * 0.55))];
      q.setFromEuler(tip.orientation);
      const dir = up.clone().applyQuaternion(q);
      const clusters = level === spec.levels ? spec.leafCardsPerTip : 2;
      for (let k = 0; k < clusters; k++) {
        addCrossedLeafCluster(
          k === 0 ? tip.origin : k % 2 === 1 ? tip.origin : mid.origin,
          dir,
          spec.leafSize * randRange(rng, 0.88, 1.32)
        );
      }
    }
  }

  buildBranch(
    new THREE.Vector3(0, 0, 0),
    new THREE.Euler(0, 0, 0),
    spec.trunkLength,
    spec.trunkRadius,
    0
  );

  const barkGeometry = mergeGeometries(barkGeos, false);
  barkGeos.forEach((g) => g.dispose());
  const leafGeometry = mergeGeometries(leafGeos, false);
  leafGeos.forEach((g) => g.dispose());

  // Compute crown bounding span & apply FluffyTree spherized normals!
  leafGeometry.computeBoundingBox();
  const bbox = leafGeometry.boundingBox!;
  const crownCenter = new THREE.Vector3();
  bbox.getCenter(crownCenter);
  const crownBaseY = bbox.min.y;
  const crownTopY = bbox.max.y;

  if (spec.fluffyPuffs) {
    const posAttr = leafGeometry.attributes.position;
    const normAttr = leafGeometry.attributes.normal;
    const outN = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      outN
        .set(
          posAttr.getX(i) - crownCenter.x * 0.82,
          posAttr.getY(i) - (crownCenter.y - (crownTopY - crownBaseY) * 0.22),
          posAttr.getZ(i) - crownCenter.z * 0.82
        )
        .normalize();
      outN.y = Math.max(-0.2, outN.y + 0.34);
      outN.normalize();
      normAttr.setXYZ(i, outN.x, outN.y, outN.z);
    }
    normAttr.needsUpdate = true;
  }

  return { barkGeometry, leafGeometry, crownBaseY, crownTopY };
}

// ============================================================================
// 4. Mid-Range LOD1 Simplified Volumetric Merged Tree & Far LOD2 Solid Meshlets
// ============================================================================
type MorphologyLodKey =
  | 'spreading_broadleaf'
  | 'slender_riparian'
  | 'palm_frond'
  | 'tropical_broadleaf'
  | 'bamboo_culm'
  | 'spruce_spire'
  | 'alpine_pine'
  | 'flowering_shrub'
  | 'alpine_krummholz'
  | 'wetland_tussock';

function buildLod1MergedTreeGeometry(kind: MorphologyLodKey): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, col: THREE.Color) => {
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = col.r;
      arr[i * 3 + 1] = col.g;
      arr[i * 3 + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };

  if (kind === 'spruce_spire') {
    const trunk = paint(new THREE.CylinderGeometry(0.09, 0.22, 2.4, 5), new THREE.Color(0x7c5e44));
    trunk.translate(0, 1.2, 0);
    parts.push(trunk);

    const tiers = [
      { y: 2.2, r: 1.55, h: 2.2, col: 0x2a4524 },
      { y: 3.4, r: 1.24, h: 2.0, col: 0x31502a },
      { y: 4.5, r: 0.9, h: 1.75, col: 0x385b2f },
      { y: 5.4, r: 0.52, h: 1.35, col: 0x3f6635 },
    ];
    tiers.forEach((t) => {
      const cone = paint(new THREE.ConeGeometry(t.r, t.h, 6), new THREE.Color(t.col));
      cone.translate(0, t.y, 0);
      parts.push(cone);
    });
  } else if (kind === 'alpine_pine') {
    const trunk = paint(new THREE.CylinderGeometry(0.11, 0.24, 2.5, 5), new THREE.Color(0x5c4636));
    trunk.translate(0, 1.25, 0);
    parts.push(trunk);
    const puffs: Array<[number, number, number, number, number]> = [
      [0, 3.6, 0, 1.35, 0x5c7c48],
      [-0.7, 3.0, 0.35, 0.95, 0x4e6c3c],
      [0.65, 3.1, -0.3, 0.92, 0x547442],
    ];
    puffs.forEach(([x, y, z, r, hex]) => {
      const p = paint(new THREE.IcosahedronGeometry(r, 0), new THREE.Color(hex));
      p.scale(1.25, 0.68, 1.25);
      p.translate(x, y, z);
      parts.push(p);
    });
  } else if (kind === 'palm_frond') {
    // Curved slender palm stem + radial crown star
    const trunk = paint(new THREE.CylinderGeometry(0.11, 0.2, 4.4, 5), new THREE.Color(0x68523d));
    trunk.rotateZ(0.08);
    trunk.translate(0.18, 2.2, 0);
    parts.push(trunk);
    for (let f = 0; f < 6; f++) {
      const ang = (f / 6) * Math.PI * 2;
      const frond = paint(new THREE.BoxGeometry(0.45, 0.12, 2.2), new THREE.Color(0x648840));
      frond.rotateX(0.28);
      frond.translate(0, 0, 1.0);
      frond.rotateY(ang);
      frond.translate(0.32, 4.3, 0);
      parts.push(frond);
    }
  } else if (kind === 'tropical_broadleaf') {
    const trunk = paint(new THREE.CylinderGeometry(0.14, 0.24, 2.1, 5), new THREE.Color(0x5c4a38));
    trunk.translate(0, 1.05, 0);
    parts.push(trunk);
    const crown = paint(new THREE.IcosahedronGeometry(1.75, 0), new THREE.Color(0x648a44));
    crown.scale(1.35, 0.56, 1.35);
    crown.translate(0, 3.0, 0);
    parts.push(crown);
  } else if (kind === 'flowering_shrub' || kind === 'alpine_krummholz') {
    const scaleY = kind === 'alpine_krummholz' ? 0.52 : 0.85;
    const puffs: Array<[number, number, number, number, number]> = [
      [0, 0.55 * scaleY, 0, 0.72, 0x5c7c46],
      [-0.45, 0.45 * scaleY, 0.24, 0.55, 0x506e3c],
      [0.45, 0.48 * scaleY, -0.22, 0.52, 0x567442],
    ];
    puffs.forEach(([x, y, z, r, hex]) => {
      const puff = paint(new THREE.IcosahedronGeometry(r, 0), new THREE.Color(hex));
      puff.scale(1.18, scaleY, 1.18);
      puff.translate(x, y, z);
      parts.push(puff);
    });
  } else if (kind === 'bamboo_culm') {
    for (let b = 0; b < 3; b++) {
      const ang = (b / 3) * Math.PI * 2;
      const culm = paint(new THREE.CylinderGeometry(0.04, 0.07, 4.0, 5), new THREE.Color(0x4b6832));
      culm.translate(Math.cos(ang) * 0.22, 2.0, Math.sin(ang) * 0.22);
      parts.push(culm);
    }
    const puff = paint(new THREE.IcosahedronGeometry(0.95, 0), new THREE.Color(0x5c8040));
    puff.scale(1.2, 0.65, 1.2);
    puff.translate(0, 3.3, 0);
    parts.push(puff);
  } else if (kind === 'wetland_tussock') {
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + 0.3;
      const blade = paint(new THREE.ConeGeometry(0.24, 1.45, 4), new THREE.Color(0x5e7d40));
      blade.translate(Math.cos(ang) * 0.16, 0.72, Math.sin(ang) * 0.16);
      parts.push(blade);
    }
  } else {
    // spreading_broadleaf / slender_riparian
    const isSlender = kind === 'slender_riparian';
    const trunk = paint(
      new THREE.CylinderGeometry(isSlender ? 0.1 : 0.14, isSlender ? 0.2 : 0.28, 2.5, 5),
      new THREE.Color(isSlender ? 0x766858 : 0x685442)
    );
    trunk.translate(0, 1.25, 0);
    parts.push(trunk);

    const puffs: Array<[number, number, number, number, number]> = [
      [0, 3.85, 0, isSlender ? 1.45 : 1.85, 0x628846],
      [-0.95, 3.3, 0.45, isSlender ? 1.05 : 1.35, 0x52743c],
      [0.95, 3.35, -0.35, isSlender ? 1.1 : 1.4, 0x5a7e40],
      [0.15, 3.25, 0.9, isSlender ? 1.0 : 1.3, 0x567a3e],
    ];
    puffs.forEach(([x, y, z, r, hex]) => {
      const puff = paint(new THREE.IcosahedronGeometry(r, 0), new THREE.Color(hex));
      puff.scale(isSlender ? 0.85 : 1.08, isSlender ? 1.15 : 0.84, isSlender ? 0.85 : 1.08);
      puff.translate(x, y, z);
      parts.push(puff);
    });
  }

  const hasNonIndexed = parts.some((p) => !p.index);
  const prepared = hasNonIndexed
    ? parts.map((p) => {
        if (!p.index) return p;
        const nonIdx = p.toNonIndexed();
        p.dispose();
        return nonIdx;
      })
    : parts;
  const merged = mergeGeometries(prepared, false);
  prepared.forEach((p) => p.dispose());
  return merged;
}

// Opaque solid Nanites LOD2 micro-meshlets (early-Z, distinct far silhouettes for palms, conifers, broadleaf, alpine cushions)
function buildLod2SolidMeshlet(kind: 'fluffy' | 'pine' | 'palm' | 'krummholz'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tmp = new THREE.Color();

  const paintGradient = (
    geo: THREE.BufferGeometry,
    lowCol: THREE.Color,
    highCol: THREE.Color,
    minY: number,
    maxY: number,
    spherizeCenterY?: number
  ) => {
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const span = Math.max(0.1, maxY - minY);
    const nVec = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(0, Math.min(1, (y - minY) / span));
      tmp.copy(lowCol).lerp(highCol, t);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;

      if (spherizeCenterY !== undefined) {
        nVec.set(pos.getX(i), y - spherizeCenterY, pos.getZ(i)).normalize();
        nVec.y = Math.max(0.25, nVec.y + 0.45);
        nVec.normalize();
        norm.setXYZ(i, nVec.x, nVec.y, nVec.z);
      }
    }
    if (spherizeCenterY !== undefined) norm.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo.index ? geo.toNonIndexed() : geo;
  };

  if (kind === 'pine') {
    const trunkRaw = new THREE.CylinderGeometry(0.16, 0.3, 1.9, 4, 1, true);
    trunkRaw.translate(0, 0.95, 0);
    const trunk = paintGradient(trunkRaw, new THREE.Color(0x3a2a1e), new THREE.Color(0x4e3a28), 0, 1.9);
    if (trunk !== trunkRaw) trunkRaw.dispose();
    parts.push(trunk);

    const lowConeRaw = new THREE.ConeGeometry(1.75, 3.1, 4, 1, true);
    lowConeRaw.translate(0, 2.75, 0);
    const lowCone = paintGradient(lowConeRaw, new THREE.Color(0x1f3a1e), new THREE.Color(0x32522c), 1.2, 4.3, 2.3);
    if (lowCone !== lowConeRaw) lowConeRaw.dispose();
    parts.push(lowCone);

    const topConeRaw = new THREE.ConeGeometry(1.22, 3.0, 4, 1, true);
    topConeRaw.rotateY(Math.PI * 0.25);
    topConeRaw.translate(0, 4.45, 0);
    const topCone = paintGradient(topConeRaw, new THREE.Color(0x264424), new THREE.Color(0x3a5c32), 2.9, 6.0, 4.0);
    if (topCone !== topConeRaw) topConeRaw.dispose();
    parts.push(topCone);
  } else if (kind === 'palm') {
    const trunkRaw = new THREE.CylinderGeometry(0.12, 0.22, 4.2, 4, 1, true);
    trunkRaw.rotateZ(0.08);
    trunkRaw.translate(0.16, 2.1, 0);
    const trunk = paintGradient(trunkRaw, new THREE.Color(0x4a3c2c), new THREE.Color(0x624e3a), 0, 4.2);
    if (trunk !== trunkRaw) trunkRaw.dispose();
    parts.push(trunk);

    const capRaw = new THREE.ConeGeometry(2.15, 1.2, 5, 1, true);
    capRaw.rotateX(Math.PI);
    capRaw.translate(0.3, 4.3, 0);
    const cap = paintGradient(capRaw, new THREE.Color(0x3c6626), new THREE.Color(0x5e8c36), 3.7, 4.9, 4.1);
    if (cap !== capRaw) capRaw.dispose();
    parts.push(cap);
  } else if (kind === 'krummholz') {
    const moundRaw = new THREE.OctahedronGeometry(1.15, 0);
    moundRaw.scale(1.25, 0.48, 1.25);
    moundRaw.translate(0, 0.45, 0);
    const mound = paintGradient(moundRaw, new THREE.Color(0x364e2c), new THREE.Color(0x56743c), 0, 1.0, 0.2);
    if (mound !== moundRaw) moundRaw.dispose();
    parts.push(mound);
  } else {
    const trunkRaw = new THREE.CylinderGeometry(0.2, 0.36, 2.2, 4, 1, true);
    trunkRaw.translate(0, 1.1, 0);
    const trunk = paintGradient(trunkRaw, new THREE.Color(0x483828), new THREE.Color(0x5e4c3a), 0, 2.2);
    if (trunk !== trunkRaw) trunkRaw.dispose();
    parts.push(trunk);

    const crownRaw = new THREE.OctahedronGeometry(2.05, 0);
    crownRaw.scale(1.16, 0.86, 1.16);
    crownRaw.translate(0, 3.65, 0);
    const crown = paintGradient(crownRaw, new THREE.Color(0x385828), new THREE.Color(0x608a3a), 1.85, 5.45, 2.9);
    if (crown !== crownRaw) crownRaw.dispose();
    parts.push(crown);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ============================================================================
// 5. Thick Faceted 3D Granite Boulders (Volumetric Cleavage Planes & Moss Shading)
// ============================================================================
export function buildFluvialBoulderGeometry(
  seed: number,
  detail = 1,
  fluvialErosion = 0.65
): THREE.BufferGeometry {
  const rng = createRng(seed);
  const baseGeo = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = baseGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  // Deterministic granite cleavage fracture planes (6 angular planes clip/bevel the boulder)
  const planes: { nx: number; ny: number; nz: number; dist: number }[] = [];
  for (let k = 0; k < 6; k++) {
    const theta = k * 1.047 + rng() * 0.65;
    const phi = (rng() - 0.35) * 1.15;
    const nx = Math.cos(phi) * Math.cos(theta);
    const ny = Math.sin(phi);
    const nz = Math.cos(phi) * Math.sin(theta);
    const len = Math.hypot(nx, ny, nz) || 1;
    planes.push({
      nx: nx / len,
      ny: ny / len,
      nz: nz / len,
      dist: 0.72 + rng() * 0.22,
    });
  }

  const p1 = rng() * 6.28;
  const p2 = rng() * 6.28;
  const p3 = rng() * 6.28;

  const baseGranite = new THREE.Color(0x888c92);
  const lightQuartz = new THREE.Color(0xa6abb2);
  const wetCol = new THREE.Color(0x2f3439);
  const darkCrevice = new THREE.Color(0x4a4e54);
  const mossTint = new THREE.Color(0x526944);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Clip against angular fracture planes for crisp blocky granite edges
    let clippedAmt = 0;
    for (let k = 0; k < planes.length; k++) {
      const pl = planes[k];
      const d = x * pl.nx + y * pl.ny + z * pl.nz;
      if (d > pl.dist) {
        const push = (d - pl.dist) * 0.88;
        x -= pl.nx * push;
        y -= pl.ny * push;
        z -= pl.nz * push;
        clippedAmt = Math.max(clippedAmt, push);
      }
    }

    const crag =
      0.14 * Math.sin(x * 2.5 + p1) * Math.cos(z * 2.3 + p2) +
      0.11 * Math.sin(y * 3.1 + x * 1.8 + p3);
    const scale = 1.02 + crag;

    // Preserve bold 3D vertical thickness & shoulder volume (no thin pancake squashing)
    x *= scale * (1.03 + fluvialErosion * 0.05);
    y *= scale * 1.06;
    const streamTaper = x < 0 ? 1.0 - Math.min(0.12, (-x) * 0.08 * fluvialErosion) : 1.0;
    z *= scale * 0.98 * streamTaper;
    if (y < -0.78) y = -0.78 + (y + 0.78) * 0.55;

    pos.setXYZ(i, x, y, z);

    const ridgeMix = Math.max(0, Math.min(1, 0.5 + crag * 2.1));
    tmp.copy(darkCrevice).lerp(baseGranite, ridgeMix);
    if (clippedAmt > 0.02) {
      tmp.lerp(lightQuartz, Math.min(0.55, clippedAmt * 1.8));
    }
    if (y < -0.18) {
      tmp.lerp(wetCol, Math.min(0.75, (-y - 0.14) * 1.45 * fluvialErosion));
    } else if (y > 0.34) {
      tmp.lerp(mossTint, Math.min(0.36, (y - 0.34) * 0.58));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  baseGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  baseGeo.computeVertexNormals();
  return baseGeo;
}

export function buildGnarledTrunkGeometry(
  length: number,
  baseRadius: number,
  seed = 42,
  withRootWad = true
): THREE.BufferGeometry {
  const rng = createRng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const segs = 9;
  const radSegs = 8;

  const curvePts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = (t - 0.48) * length;
    const bendY = Math.sin(t * Math.PI * 1.2 + rng() * 0.4) * 0.08 * length * 0.18;
    const bendZ = Math.sin(t * Math.PI * 1.5 + seed) * 0.12 * (1 - t * 0.2);
    curvePts.push(new THREE.Vector3(x, bendY, bendZ));
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const dryBark = new THREE.Color(0xffffff);
  const wetBark = new THREE.Color(0x56463a);
  const tmp = new THREE.Color();

  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const center = curvePts[s];
    const next = curvePts[Math.min(segs, s + 1)];
    const prev = curvePts[Math.max(0, s - 1)];
    const tangent = next.clone().sub(prev).normalize();
    const refUp = new THREE.Vector3(0, 1, 0);
    const sideZ = tangent.clone().cross(refUp).normalize();
    const sideY = sideZ.clone().cross(tangent).normalize();

    const rootFlare = withRootWad && t < 0.22 ? 1 + Math.pow(1 - t / 0.22, 1.5) * 0.65 : 1;
    const r = Math.max(0.055, baseRadius * (1 - 0.56 * t) * rootFlare);

    for (let j = 0; j <= radSegs; j++) {
      const ang = (j / radSegs) * Math.PI * 2;
      const rootFlute =
        withRootWad && t < 0.2 ? 1 + 0.22 * Math.sin(ang * 4 + seed) * (1 - t / 0.2) : 1;
      const nVec = sideZ
        .clone()
        .multiplyScalar(Math.cos(ang))
        .addScaledVector(sideY, Math.sin(ang));
      const p = center.clone().addScaledVector(nVec, r * rootFlute);
      positions.push(p.x, p.y, p.z);
      normals.push(nVec.x, nVec.y, nVec.z);
      uvs.push(j / radSegs, t * 2.8);

      const wetFactor = Math.max(0, Math.min(1, (0.04 - p.y) / (baseRadius * 0.9 + 0.08)));
      tmp.copy(dryBark).lerp(wetBark, wetFactor * 0.85);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = radSegs + 1;
  for (let s = 0; s < segs; s++) {
    for (let j = 0; j < radSegs; j++) {
      const a = s * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const mainGeo = new THREE.BufferGeometry();
  mainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mainGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  mainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  mainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mainGeo.setIndex(indices);
  parts.push(mainGeo);

  const addStub = (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    r0: number,
    r1: number,
    colHex: number
  ) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 6);
    g.translate(0, len * 0.5, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize()
    );
    g.applyQuaternion(quat);
    g.translate(origin.x, origin.y, origin.z);
    const vCount = g.attributes.position.count;
    const cArr = new Float32Array(vCount * 3);
    const c = new THREE.Color(colHex);
    for (let k = 0; k < vCount; k++) {
      cArr[k * 3] = c.r;
      cArr[k * 3 + 1] = c.g;
      cArr[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    parts.push(g);
  };

  if (withRootWad) {
    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + rng() * 0.4;
      const dir = new THREE.Vector3(-0.82, Math.sin(ang) * 0.68 + 0.15, Math.cos(ang) * 0.68);
      addStub(
        curvePts[0].clone().add(new THREE.Vector3(0.08, 0, 0)),
        dir,
        baseRadius * randRange(rng, 1.9, 2.9),
        baseRadius * 0.42,
        baseRadius * 0.1,
        0x725b49
      );
    }
  }

  for (let b = 0; b < 3; b++) {
    const idx = Math.min(segs - 1, 2 + b * 2);
    const origin = curvePts[idx];
    const ang = b * 2.1 + rng() * 0.6;
    const dir = new THREE.Vector3(0.45, 0.55 + rng() * 0.25, Math.sin(ang) * 0.72);
    addStub(
      origin,
      dir,
      baseRadius * randRange(rng, 2.2, 3.6),
      baseRadius * 0.36,
      baseRadius * 0.12,
      0x998573
    );
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

export function createRockTexture(anisotropy = 4): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  const cImg = cCtx.createImageData(size, size);
  const hImg = hCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ty = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * Math.PI * 2;
      const strata =
        0.5 +
        0.26 * Math.sin(ty * 4 + Math.sin(tx * 3) * 0.8) +
        0.16 * Math.cos(tx * 7 + ty * 5);
      const speckle = Math.abs(Math.sin(x * 17.3 + y * 31.7) * 4375.5) % 1;
      const val = Math.max(0, Math.min(1, strata * 0.72 + speckle * 0.28));

      const idx = (y * size + x) * 4;
      const tone = Math.round(145 + val * 95);
      cImg.data[idx] = tone;
      cImg.data[idx + 1] = Math.round(tone * 0.98);
      cImg.data[idx + 2] = Math.round(tone * 0.94);
      cImg.data[idx + 3] = 255;

      const hByte = Math.round(val * 255);
      hImg.data[idx] = hByte;
      hImg.data[idx + 1] = hByte;
      hImg.data[idx + 2] = hByte;
      hImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const normalMap = heightCanvasToNormalTexture(hCanvas, 2.4, 1, 1);
  normalMap.anisotropy = anisotropy;

  return { map, normalMap };
}

// ============================================================================
// 6. Realistic Alpha-Tested Meadow Grass (Samukashvili/LUMEN-PS & Poly Haven)
// ============================================================================

// High-resolution procedural grass blade cluster texture with translucent chlorophyll gradient & wild alpine clover/buttercups
function createNaturalGrassTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const rng = createRng(8821);

  // Draw 32 organic tapered grass blades with translucent green chlorophyll gradient
  for (let i = 0; i < 32; i++) {
    const baseX = size * 0.5 + (rng() - 0.5) * 88;
    const baseY = size * 0.99;
    const bladeHeight = size * (0.68 + rng() * 0.28);
    const lean = (rng() - 0.5) * 170;
    const curveX = (rng() - 0.5) * 95;
    const tipX = baseX + lean;
    const tipY = baseY - bladeHeight;
    const midX = baseX + curveX;
    const midY = baseY - bladeHeight * 0.52;
    const w = 7.5 + rng() * 6.0;

    const grad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    grad.addColorStop(0.0, '#1c2d13'); // rich dark soil-bound chlorophyll
    grad.addColorStop(0.35, '#3b6522'); // healthy meadow green
    grad.addColorStop(0.72, '#6ea32f'); // sunlit vibrant blade
    grad.addColorStop(1.0, '#a5d64c'); // golden sunlit translucent tip

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - w * 0.5, baseY);
    ctx.quadraticCurveTo(midX - w * 0.35, midY, tipX, tipY);
    ctx.quadraticCurveTo(midX + w * 0.35, midY, baseX + w * 0.5, baseY);
    ctx.closePath();
    ctx.fill();

    // Central subtle rib vein for 3D realism
    ctx.strokeStyle = 'rgba(215, 245, 140, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();
  }

  // Add delicate wild alpine meadow flowers (tiny yellow buttercups & white alpine clover)
  for (let f = 0; f < 6; f++) {
    const fx = size * 0.5 + (rng() - 0.5) * 130;
    const fy = size * 0.48 + rng() * 140;
    const flowerRadius = 4.5 + rng() * 3.5;
    ctx.fillStyle = f % 2 === 0 ? '#fde047' : '#f8fafc';
    ctx.beginPath();
    ctx.arc(fx, fy, flowerRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(fx, fy, flowerRadius * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

// LUMEN-PS grass blade shader with synchronized world-space directional wind wave
function attachLumenGrassShader(
  material: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  swayScale: number
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindSpeed = wind.uWindSpeed;
    shader.uniforms.uWindDir = wind.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindSpeed;
        uniform vec2 uWindDir;
        varying vec3 vGrassWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 gWorldMat = modelMatrix;
        #ifdef USE_INSTANCING
          gWorldMat = gWorldMat * instanceMatrix;
        #endif
        vec4 gwPos = gWorldMat * vec4(transformed, 1.0);
        vGrassWorldPos = gwPos.xyz;

        // Height-squared directional wave sway (stiff root, sweeping directional wave tips)
        float hFactor = clamp(transformed.y / 0.38, 0.0, 1.0);
        float hWeight = hFactor * hFactor;
        float gAlong = dot(gwPos.xz, uWindDir);
        float gAcross = dot(gwPos.xz, vec2(-uWindDir.y, uWindDir.x));
        float gRate = 1.95 + uWindSpeed * 0.34;
        float mainWave = sin(gAlong * 0.085 - uWindTime * gRate + gAcross * 0.025);
        float subWave = sin(gAlong * 0.22 - uWindTime * (gRate * 1.45)) * 0.28;
        float amp = ${swayScale.toFixed(4)} * (0.55 + uWindSpeed * 0.24) * hWeight;
        float gSway = (0.42 + mainWave * 0.62 + subWave) * amp;
        vec3 gwDelta = vec3(uWindDir.x, 0.0, uWindDir.y) * gSway;
        vec3 gc0 = gWorldMat[0].xyz;
        vec3 gc1 = gWorldMat[1].xyz;
        vec3 gc2 = gWorldMat[2].xyz;
        transformed.x += dot(gwDelta, gc0) / max(0.0001, dot(gc0, gc0));
        transformed.y += dot(gwDelta, gc1) / max(0.0001, dot(gc1, gc1));
        transformed.z += dot(gwDelta, gc2) / max(0.0001, dot(gc2, gc2));`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGrassWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // LUMEN-PS chlorophyll translucency / subsurface scattering backlight
        vec3 lightDir = normalize(vec3(0.55, 0.75, -0.38));
        vec3 vDir = normalize(cameraPosition - vGrassWorldPos);
        float sssBacklight = max(0.0, dot(-lightDir, vDir));
        vec3 transTint = vec3(0.95, 1.18, 0.42) * pow(sssBacklight, 2.7) * 0.45;
        diffuseColor.rgb += diffuseColor.rgb * transTint;`
      );
  };
  material.customProgramCacheKey = () => `lumen-dir-grass-v2-${swayScale.toFixed(3)}`;
}

// 3-way crossed curved quad cluster for natural 3D grass tufts (0.36m realistic height)
function buildNaturalGrassTuftGeometry(): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  const angles = [0.15, Math.PI / 3 + 0.1, (2 * Math.PI) / 3 + 0.05];
  const width = 0.45;
  const height = 0.36;

  for (let i = 0; i < angles.length; i++) {
    const ang = angles[i];
    const card = new THREE.PlaneGeometry(width, height, 1, 2);
    // Pivot at bottom base (y=0) so grass stands firmly on terrain
    card.translate(0, height * 0.5, 0);

    // Natural curved blade flare
    const pos = card.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const y = pos.getY(v);
      if (y > height * 0.4) {
        const lean = Math.sin((y / height) * Math.PI * 0.5) * 0.04 * (i % 2 === 0 ? 1 : -1);
        pos.setZ(v, pos.getZ(v) + lean);
      }
    }
    card.rotateY(ang);
    cards.push(card);
  }

  const merged = mergeGeometries(cards, false);
  cards.forEach((c) => c.dispose());

  // Spherize normals outward so grass tuft is softly illuminated from all angles
  const norm = merged.attributes.normal;
  const pos = merged.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < norm.count; i++) {
    v.set(pos.getX(i), Math.max(0.12, pos.getY(i) * 0.7), pos.getZ(i)).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  norm.needsUpdate = true;
  return merged;
}

function buildReedClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stalkColor = new THREE.Color(0x526e37);
  const headColor = new THREE.Color(0x4b2e1e);

  const colorize = (geo: THREE.BufferGeometry, col: THREE.Color) => {
    const count = geo.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = col.r;
      arr[i * 3 + 1] = col.g;
      arr[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  };

  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.3;
    const h = 1.05 + (i % 2) * 0.32;
    const stalk = new THREE.CylinderGeometry(0.016, 0.028, h, 5);
    stalk.translate(0, h * 0.5, 0);
    stalk.rotateZ((i % 2 === 0 ? 1 : -1) * 0.08);
    stalk.rotateY(ang);
    stalk.translate(Math.cos(ang) * 0.14, 0, Math.sin(ang) * 0.14);
    colorize(stalk, stalkColor);
    parts.push(stalk);

    if (i < 2) {
      const head = new THREE.CylinderGeometry(0.042, 0.042, 0.24, 6);
      head.translate(0, h * 0.85, 0);
      head.rotateZ((i % 2 === 0 ? 1 : -1) * 0.08);
      head.rotateY(ang);
      head.translate(Math.cos(ang) * 0.14, 0, Math.sin(ang) * 0.14);
      colorize(head, headColor);
      parts.push(head);
    }
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

// Pre-allocated scratch helpers for zero-GC Nanites frustum + LOD updates
const _dummy = new THREE.Object3D();
const _tint = new THREE.Color();
const _frustum = new THREE.Frustum();
const _projScreenMat = new THREE.Matrix4();
const _curCamDir = new THREE.Vector3();
const _chunkSphere = new THREE.Sphere();

export interface RealisticNatureSystem {
  group: THREE.Group;
  totalFloraCount: number;
  treesAndShrubsCount: number;
  vegetationPlan: BasinVegetationPlan;
  setRefractionPass: (inRefraction: boolean) => void;
  updateFloodWash: (
    surgeWaveX: number | null,
    floodWaterRiseM: number,
    flowSpeed: number,
    elapsed: number,
    dt: number
  ) => void;
  resetFloodWash: () => void;
  update: (
    elapsed: number,
    windSpeedMps: number,
    activeCamera?: THREE.Camera,
    windAngleRad?: number
  ) => void;
  dispose: () => void;
}

function buildPalmTreeGeometry(): {
  barkGeometry: THREE.BufferGeometry;
  leafGeometry: THREE.BufferGeometry;
  crownBaseY: number;
  crownTopY: number;
} {
  const trunkParts: THREE.BufferGeometry[] = [];
  const frondParts: THREE.BufferGeometry[] = [];
  const segs = 10;
  const totalH = 4.9;
  const leanX = 0.55;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const y0 = t0 * totalH;
    const y1 = t1 * totalH;
    const x0 = Math.pow(t0, 1.65) * leanX;
    const x1 = Math.pow(t1, 1.65) * leanX;
    const r0 = 0.21 * (1 - 0.52 * t0);
    const r1 = 0.21 * (1 - 0.52 * t1);
    const seg = new THREE.CylinderGeometry(r1, r0, (y1 - y0) * 1.08, 6);
    seg.translate(0, (y1 - y0) * 0.5, 0);
    const dx = x1 - x0;
    const dy = y1 - y0;
    seg.rotateZ(-Math.atan2(dx, dy));
    seg.translate(x0, y0, 0);
    trunkParts.push(seg);
  }
  const crownX = leanX;
  const crownY = totalH - 0.08;
  // 9 radiating arched palm fronds
  for (let f = 0; f < 9; f++) {
    const yaw = (f / 9) * Math.PI * 2 + (f % 2) * 0.14;
    const pitch = f % 3 === 0 ? 0.22 : f % 3 === 1 ? 0.48 : 0.72;
    const frondLen = 2.4 + (f % 2) * 0.45;
    const cardA = new THREE.PlaneGeometry(0.95, frondLen, 1, 3);
    const pA = cardA.attributes.position;
    for (let v = 0; v < pA.count; v++) {
      const ly = pA.getY(v) + frondLen * 0.5;
      pA.setY(v, ly);
      const t = ly / frondLen;
      pA.setZ(v, pA.getZ(v) - t * t * 0.78);
    }
    cardA.rotateX(Math.PI * 0.5 - pitch);
    cardA.rotateY(yaw);
    cardA.translate(crownX, crownY, 0);
    frondParts.push(cardA);

    const cardB = new THREE.PlaneGeometry(0.8, frondLen, 1, 3);
    const pB = cardB.attributes.position;
    for (let v = 0; v < pB.count; v++) {
      const ly = pB.getY(v) + frondLen * 0.5;
      pB.setY(v, ly);
      const t = ly / frondLen;
      pB.setZ(v, pB.getZ(v) - t * t * 0.78);
    }
    cardB.rotateZ(0.45);
    cardB.rotateX(Math.PI * 0.5 - pitch);
    cardB.rotateY(yaw);
    cardB.translate(crownX, crownY, 0);
    frondParts.push(cardB);
  }

  const barkGeometry = mergeGeometries(trunkParts, false);
  trunkParts.forEach((g) => g.dispose());
  const leafGeometry = mergeGeometries(frondParts, false);
  frondParts.forEach((g) => g.dispose());
  leafGeometry.computeVertexNormals();
  return { barkGeometry, leafGeometry, crownBaseY: crownY - 1.1, crownTopY: crownY + 1.4 };
}

function buildWetlandTussockGeometry(): {
  barkGeometry: THREE.BufferGeometry;
  leafGeometry: THREE.BufferGeometry;
  crownBaseY: number;
  crownTopY: number;
} {
  const stalkParts: THREE.BufferGeometry[] = [];
  const plumeParts: THREE.BufferGeometry[] = [];
  const rng = createRng(4112);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rng() * 0.4;
    const h = 1.0 + rng() * 0.65;
    const stalk = new THREE.CylinderGeometry(0.02, 0.04, h, 4);
    stalk.translate(0, h * 0.5, 0);
    stalk.rotateZ(0.18 + rng() * 0.2);
    stalk.rotateY(ang);
    stalkParts.push(stalk);

    const card = new THREE.PlaneGeometry(0.55, h * 1.15);
    card.translate(0, h * 0.55, 0);
    card.rotateZ(0.16 + rng() * 0.18);
    card.rotateY(ang);
    plumeParts.push(card);
  }
  const barkGeometry = mergeGeometries(stalkParts, false);
  stalkParts.forEach((g) => g.dispose());
  const leafGeometry = mergeGeometries(plumeParts, false);
  plumeParts.forEach((g) => g.dispose());
  return { barkGeometry, leafGeometry, crownBaseY: 0.1, crownTopY: 1.7 };
}

export function buildRealisticNatureEcosystem(
  scenario: ScenarioDefinition,
  anisotropy: number
): RealisticNatureSystem {
  const group = new THREE.Group();
  const macroForestGroup = new THREE.Group();
  group.add(macroForestGroup);
  const innerGrassMeshes: THREE.Object3D[] = [];
  const lastLodCamPos = new THREE.Vector3(999999, 999999, 999999);
  const lastLodCamDir = new THREE.Vector3(0, 0, 1);
  const wind: WindUniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 3.2 },
    uWindDir: { value: new THREE.Vector2(Math.cos(0.72), Math.sin(0.72)).normalize() },
  };

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];
  const texturesToDispose: THREE.Texture[] = [];

  const stationZ = macroRiverCenterZ(-35, scenario.id) + macroRiverHalfWidth(-35, scenario) + 3.2;
  const isClearOfStructures = (x: number, z: number) => {
    if (x > -45 && x < -27 && z > stationZ - 4.5 && z < stationZ + 6.5) {
      return false;
    }
    if (Math.hypot(x - scenario.droneStart.x, z - scenario.droneStart.z) < 4.5) return false;
    const towerCz = macroRiverCenterZ(-1500, scenario.id);
    const towerOffset = macroRiverHalfWidth(-1500, scenario) + 20;
    if (
      Math.hypot(x - -1500, z - (towerCz + towerOffset)) < 14 ||
      Math.hypot(x - -1500, z - (towerCz - towerOffset)) < 14
    ) {
      return false;
    }
    for (const obs of scenario.obstacles) {
      if (Math.hypot(x - obs.x, z - obs.z) < obs.radius + 1.8) return false;
    }
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) return false;
    return true;
  };

  // -------------------------------------------------------------------------
  // A. Shared Procedural Textures & 10 Distinct 3D Botanical Morphology Assets
  // -------------------------------------------------------------------------
  const oakBark = createBarkTexturePair('oak', anisotropy);
  const pineBark = createBarkTexturePair('pine', anisotropy);
  const willowBark = createBarkTexturePair('willow', anisotropy);
  texturesToDispose.push(
    oakBark.map,
    oakBark.normalMap,
    pineBark.map,
    pineBark.normalMap,
    willowBark.map,
    willowBark.normalMap
  );

  const broadleafTex = createFluffyLeafTexture('broadleaf', anisotropy);
  const pineLeafTex = createFluffyLeafTexture('pine', anisotropy);
  const shrubLeafTex = createFluffyLeafTexture('shrub', anisotropy);
  texturesToDispose.push(broadleafTex, pineLeafTex, shrubLeafTex);

  // 0: Spreading Broadleaf (Oaks, Maples, Beech, Walnut, Teak, Mahogany)
  const oakGeo = buildEzTreeGeometries({
    seed: 101,
    levels: 2,
    trunkLength: 3.1,
    trunkRadius: 0.34,
    taper: 0.58,
    gnarliness: 0.24,
    branchAngle: 0.72,
    childrenCount: [4, 4, 2],
    leafSize: 2.75,
    leafCardsPerTip: 4,
    droop: 0.04,
    fluffyPuffs: true,
  });
  // 1: Slender Riparian (Willows, Birches, Alder, Aspen, Poplar)
  const riparianGeo = buildEzTreeGeometries({
    seed: 303,
    levels: 2,
    trunkLength: 2.8,
    trunkRadius: 0.22,
    taper: 0.58,
    gnarliness: 0.3,
    branchAngle: 0.56,
    childrenCount: [4, 3, 2],
    leafSize: 2.25,
    leafCardsPerTip: 4,
    droop: 0.14,
    fluffyPuffs: true,
  });
  // 2: Tropical Palm Fronds (Coconut Palm, Date Palm, Papaya)
  const palmGeo = buildPalmTreeGeometry();
  // 3: Tropical Umbrella Broadleaf (Banana, Royal Poinciana, Mangrove, Citrus)
  const tropicalGeo = buildEzTreeGeometries({
    seed: 404,
    levels: 2,
    trunkLength: 2.1,
    trunkRadius: 0.25,
    taper: 0.52,
    gnarliness: 0.28,
    branchAngle: 0.92,
    childrenCount: [5, 3, 2],
    leafSize: 2.95,
    leafCardsPerTip: 4,
    droop: 0.1,
    fluffyPuffs: true,
  });

  // 4: Bamboo Multi-Culm Clumps
  function buildBambooGeometry(): { culmGeometry: THREE.BufferGeometry; leafGeometry: THREE.BufferGeometry } {
    const culmParts: THREE.BufferGeometry[] = [];
    const leafParts: THREE.BufferGeometry[] = [];
    const rng = createRng(7733);
    for (let c = 0; c < 6; c++) {
      const height = randRange(rng, 5.5, 7.8);
      const radius = randRange(rng, 0.06, 0.1);
      const culm = new THREE.CylinderGeometry(radius * 0.82, radius, height, 5, 8);
      culm.translate(0, height * 0.5, 0);
      culm.rotateZ((rng() - 0.5) * 0.12);
      culm.rotateX((rng() - 0.5) * 0.12);
      const offsetX = ((c % 3) - 1) * 0.35 + (rng() - 0.5) * 0.2;
      const offsetZ = (Math.floor(c / 3) - 0.5) * 0.35 + (rng() - 0.5) * 0.2;
      culm.translate(offsetX, 0, offsetZ);
      culmParts.push(culm);

      for (let l = 0; l < 5; l++) {
        const leaf = new THREE.PlaneGeometry(0.35, 1.4);
        leaf.rotateX(0.45 + rng() * 0.3);
        leaf.rotateY(l * 1.25 + rng() * 0.5);
        leaf.translate(offsetX + (rng() - 0.5) * 0.2, height * (0.65 + l * 0.07), offsetZ + (rng() - 0.5) * 0.2);
        leafParts.push(leaf);
      }
    }
    const culmGeometry = mergeGeometries(culmParts, false);
    culmParts.forEach((g) => g.dispose());
    const leafGeometry = mergeGeometries(leafParts, false);
    leafParts.forEach((g) => g.dispose());
    return { culmGeometry, leafGeometry };
  }
  const bambooGeo = buildBambooGeometry();

  // 5: Cold-Climate Spruce / Fir Spire
  const spruceGeo = buildEzTreeGeometries({
    seed: 202,
    levels: 2,
    trunkLength: 5.1,
    trunkRadius: 0.27,
    taper: 0.78,
    gnarliness: 0.06,
    branchAngle: 1.12,
    childrenCount: [8, 3, 2],
    leafSize: 2.45,
    leafCardsPerTip: 4,
    droop: 0.24,
    fluffyPuffs: false,
  });
  // 6: Rugged Alpine Pine / Larch / Juniper
  const alpinePineGeo = buildEzTreeGeometries({
    seed: 606,
    levels: 2,
    trunkLength: 4.1,
    trunkRadius: 0.31,
    taper: 0.68,
    gnarliness: 0.22,
    branchAngle: 0.94,
    childrenCount: [5, 3, 2],
    leafSize: 2.55,
    leafCardsPerTip: 4,
    droop: 0.12,
    fluffyPuffs: false,
  });
  // 7: Flowering Shrub Cluster
  const shrubGeo = buildEzTreeGeometries({
    seed: 555,
    levels: 1,
    trunkLength: 0.72,
    trunkRadius: 0.09,
    taper: 0.65,
    gnarliness: 0.35,
    branchAngle: 0.85,
    childrenCount: [5, 2],
    leafSize: 1.12,
    leafCardsPerTip: 3,
    droop: 0.05,
    fluffyPuffs: true,
  });
  // 8: High-Alpine Krummholz / Dwarf Willow & Cushion Heath
  const krummholzGeo = buildEzTreeGeometries({
    seed: 808,
    levels: 1,
    trunkLength: 0.38,
    trunkRadius: 0.08,
    taper: 0.62,
    gnarliness: 0.55,
    branchAngle: 1.18,
    childrenCount: [6, 2],
    leafSize: 0.96,
    leafCardsPerTip: 4,
    droop: 0.12,
    fluffyPuffs: true,
  });
  // 9: Wetland Tussock / Iris / Pampas Clump
  const tussockGeo = buildWetlandTussockGeometry();

  geometriesToDispose.push(
    oakGeo.barkGeometry,
    oakGeo.leafGeometry,
    riparianGeo.barkGeometry,
    riparianGeo.leafGeometry,
    palmGeo.barkGeometry,
    palmGeo.leafGeometry,
    tropicalGeo.barkGeometry,
    tropicalGeo.leafGeometry,
    bambooGeo.culmGeometry,
    bambooGeo.leafGeometry,
    spruceGeo.barkGeometry,
    spruceGeo.leafGeometry,
    alpinePineGeo.barkGeometry,
    alpinePineGeo.leafGeometry,
    shrubGeo.barkGeometry,
    shrubGeo.leafGeometry,
    krummholzGeo.barkGeometry,
    krummholzGeo.leafGeometry,
    tussockGeo.barkGeometry,
    tussockGeo.leafGeometry
  );

  // Materials for LOD 0 high-craft trees
  const makeBarkMat = (tex: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.92,
      metalness: 0.02,
    });
    attachWindShader(m, wind, 0.032, 0.35);
    materialsToDispose.push(m);
    return m;
  };
  const oakBarkMat = makeBarkMat(oakBark);
  const alderBarkMat = makeBarkMat(willowBark);
  const pineBarkMat = makeBarkMat(pineBark);
  const shrubBarkMat = makeBarkMat(willowBark);
  const bambooCulmMat = new THREE.MeshStandardMaterial({
    color: 0x769454,
    roughness: 0.45,
    metalness: 0.08,
  });
  attachWindShader(bambooCulmMat, wind, 0.065, 0.2);
  materialsToDispose.push(bambooCulmMat);

  const oakLeafMat = new THREE.MeshStandardMaterial({
    map: broadleafTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
  });
  attachFluffyFoliageShader(
    oakLeafMat,
    wind,
    0.082,
    oakGeo.crownBaseY,
    oakGeo.crownTopY - oakGeo.crownBaseY
  );

  const alderLeafMat = new THREE.MeshStandardMaterial({
    map: broadleafTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
  });
  attachFluffyFoliageShader(
    alderLeafMat,
    wind,
    0.085,
    riparianGeo.crownBaseY,
    riparianGeo.crownTopY - riparianGeo.crownBaseY
  );

  const palmLeafMat = new THREE.MeshStandardMaterial({
    map: broadleafTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.64,
    metalness: 0.02,
  });
  attachWindShader(palmLeafMat, wind, 0.11, 2.2);

  const pineLeafMat = new THREE.MeshStandardMaterial({
    map: pineLeafTex,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.02,
  });
  attachWindShader(pineLeafMat, wind, 0.072, 0.65);

  const shrubLeafMat = new THREE.MeshStandardMaterial({
    map: shrubLeafTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.02,
  });
  attachFluffyFoliageShader(
    shrubLeafMat,
    wind,
    0.09,
    shrubGeo.crownBaseY,
    shrubGeo.crownTopY - shrubGeo.crownBaseY
  );

  const bambooLeafMat = new THREE.MeshStandardMaterial({
    map: shrubLeafTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.02,
  });
  attachWindShader(bambooLeafMat, wind, 0.12, 4.0);

  materialsToDispose.push(oakLeafMat, alderLeafMat, palmLeafMat, pineLeafMat, shrubLeafMat, bambooLeafMat);

  // Ordered exactly matching MORPHOLOGY_3D_CODES (0..9)
  const lod0WoodyAssets = [
    { barkGeo: oakGeo.barkGeometry, leafGeo: oakGeo.leafGeometry, barkMat: oakBarkMat, leafMat: oakLeafMat },
    { barkGeo: riparianGeo.barkGeometry, leafGeo: riparianGeo.leafGeometry, barkMat: alderBarkMat, leafMat: alderLeafMat },
    { barkGeo: palmGeo.barkGeometry, leafGeo: palmGeo.leafGeometry, barkMat: oakBarkMat, leafMat: palmLeafMat },
    { barkGeo: tropicalGeo.barkGeometry, leafGeo: tropicalGeo.leafGeometry, barkMat: oakBarkMat, leafMat: palmLeafMat },
    { barkGeo: bambooGeo.culmGeometry, leafGeo: bambooGeo.leafGeometry, barkMat: bambooCulmMat, leafMat: bambooLeafMat },
    { barkGeo: spruceGeo.barkGeometry, leafGeo: spruceGeo.leafGeometry, barkMat: pineBarkMat, leafMat: pineLeafMat },
    { barkGeo: alpinePineGeo.barkGeometry, leafGeo: alpinePineGeo.leafGeometry, barkMat: pineBarkMat, leafMat: pineLeafMat },
    { barkGeo: shrubGeo.barkGeometry, leafGeo: shrubGeo.leafGeometry, barkMat: shrubBarkMat, leafMat: shrubLeafMat },
    { barkGeo: krummholzGeo.barkGeometry, leafGeo: krummholzGeo.leafGeometry, barkMat: shrubBarkMat, leafMat: shrubLeafMat },
    { barkGeo: tussockGeo.barkGeometry, leafGeo: tussockGeo.leafGeometry, barkMat: bambooCulmMat, leafMat: shrubLeafMat },
  ];

  // LOD 1 simplified volumetric geometries + material (all 10 morphologies)
  const lod1Geos = [
    buildLod1MergedTreeGeometry('spreading_broadleaf'),
    buildLod1MergedTreeGeometry('slender_riparian'),
    buildLod1MergedTreeGeometry('palm_frond'),
    buildLod1MergedTreeGeometry('tropical_broadleaf'),
    buildLod1MergedTreeGeometry('bamboo_culm'),
    buildLod1MergedTreeGeometry('spruce_spire'),
    buildLod1MergedTreeGeometry('alpine_pine'),
    buildLod1MergedTreeGeometry('flowering_shrub'),
    buildLod1MergedTreeGeometry('alpine_krummholz'),
    buildLod1MergedTreeGeometry('wetland_tussock'),
  ];
  geometriesToDispose.push(...lod1Geos);

  const lod1Mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.02,
  });
  attachWindShader(lod1Mat, wind, 0.055, 0.35);
  materialsToDispose.push(lod1Mat);

  // LOD 2 Nanites opaque solid micro-meshlets (early-Z, distinct far silhouettes)
  const lod2FluffyGeo = buildLod2SolidMeshlet('fluffy');
  const lod2PineGeo = buildLod2SolidMeshlet('pine');
  const lod2PalmGeo = buildLod2SolidMeshlet('palm');
  const lod2KrummholzGeo = buildLod2SolidMeshlet('krummholz');
  geometriesToDispose.push(lod2FluffyGeo, lod2PineGeo, lod2PalmGeo, lod2KrummholzGeo);

  const lod2SolidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.01,
  });
  materialsToDispose.push(lod2SolidMat);

  // Natural alpha-tested meadow grass & shore reeds (Poly Haven PBR & LUMEN-PS)
  const naturalGrassTex = createNaturalGrassTexture(anisotropy);
  texturesToDispose.push(naturalGrassTex);

  const grassGeo = buildNaturalGrassTuftGeometry();
  const reedGeo = buildReedClumpGeometry();
  geometriesToDispose.push(grassGeo, reedGeo);

  const grassMat = new THREE.MeshStandardMaterial({
    map: naturalGrassTex,
    alphaTest: 0.36,
    roughness: 0.68,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  attachLumenGrassShader(grassMat, wind, 0.12);

  const reedMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
  });
  attachWindShader(reedMat, wind, 0.14, 0.08);
  materialsToDispose.push(grassMat, reedMat);

  // -------------------------------------------------------------------------
  // B. Generate 100x Spatial Chunks via Vegetation Biome Planner
  // -------------------------------------------------------------------------
  const plan = generateBasinVegetationPlan(scenario);

  // Build static high-detail inner SAR corridor meshes (always crisp for main view + Drone/USV cams)
  // and static per-chunk opaque Nanites LOD2 micro-meshlets for outer macro chunks
  interface MacroChunkRuntime {
    cx: number;
    cz: number;
    radius: number;
    woodyCount: number;
    woodyData: Float32Array;
    grassCount: number;
    grassData: Float32Array;
    reedCount: number;
    reedData: Float32Array;
    lod2FluffyMesh: THREE.InstancedMesh | null;
    lod2PineMesh: THREE.InstancedMesh | null;
    lod2PalmMesh: THREE.InstancedMesh | null;
    lod2KrummholzMesh: THREE.InstancedMesh | null;
  }

  const macroChunks: MacroChunkRuntime[] = [];

  interface WashableItem {
    mesh: THREE.InstancedMesh;
    index: number;
    origX: number;
    origY: number;
    origZ: number;
    curX: number;
    curY: number;
    curZ: number;
    rotX: number;
    rotY: number;
    rotZ: number;
    sx: number;
    sy: number;
    sz: number;
    groundY: number;
    washable: boolean;
    dragFactor: number;
    washed: boolean;
  }
  const washItems: WashableItem[] = [];

  for (const ch of plan.chunks) {
    if (ch.isInnerCorridor) {
      const bySp: number[][] = Array.from({ length: 10 }, () => []);
      for (let i = 0; i < ch.woodyCount; i++) {
        const off = i * WOODY_STRIDE;
        const morphCode = Math.max(0, Math.min(9, Math.round(ch.woodyData[off + 5])));
        bySp[morphCode].push(i);
      }
      for (let sp = 0; sp < 10; sp++) {
        const idxs = bySp[sp];
        if (idxs.length === 0) continue;
        const asset = lod0WoodyAssets[sp];
        const barkInst = new THREE.InstancedMesh(asset.barkGeo, asset.barkMat, idxs.length);
        const leafInst = new THREE.InstancedMesh(asset.leafGeo, asset.leafMat, idxs.length);
        barkInst.castShadow = true;
        barkInst.receiveShadow = true;
        leafInst.castShadow = true;
        leafInst.receiveShadow = true;

        idxs.forEach((srcIdx, outIdx) => {
          const off = srcIdx * WOODY_STRIDE;
          _dummy.position.set(ch.woodyData[off], ch.woodyData[off + 1], ch.woodyData[off + 2]);
          _dummy.rotation.set(0, ch.woodyData[off + 4], 0);
          _dummy.scale.setScalar(ch.woodyData[off + 3]);
          _dummy.updateMatrix();
          barkInst.setMatrixAt(outIdx, _dummy.matrix);
          leafInst.setMatrixAt(outIdx, _dummy.matrix);
          _tint.setRGB(ch.woodyData[off + 6], ch.woodyData[off + 7], ch.woodyData[off + 8]);
          leafInst.setColorAt(outIdx, _tint);
        });
        barkInst.instanceMatrix.needsUpdate = true;
        leafInst.instanceMatrix.needsUpdate = true;
        if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
        barkInst.computeBoundingSphere();
        leafInst.computeBoundingSphere();
        group.add(barkInst);
        group.add(leafInst);
      }

      if (ch.grassCount > 0) {
        const nearIdxs: number[] = [];
        const nearCap = 520;
        const nearStride = Math.max(1, Math.floor(ch.grassCount / nearCap));
        for (let i = 0; i < ch.grassCount && nearIdxs.length < nearCap; i += nearStride) {
          nearIdxs.push(i);
        }

        if (nearIdxs.length > 0) {
          const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, nearIdxs.length);
          grassInst.receiveShadow = true;
          nearIdxs.forEach((srcIdx, outIdx) => {
            const off = srcIdx * 6;
            const s = 0.85 + ((srcIdx * 17) % 36) * 0.01;
            const t = ch.grassData[off + 5];
            _dummy.position.set(ch.grassData[off], ch.grassData[off + 1], ch.grassData[off + 2]);
            _dummy.rotation.set(0, ch.grassData[off + 4], 0);
            _dummy.scale.set(s, s * (0.95 + (t - 0.72) * 0.4), s);
            _dummy.updateMatrix();
            grassInst.setMatrixAt(outIdx, _dummy.matrix);
          });
          grassInst.instanceMatrix.needsUpdate = true;
          grassInst.computeBoundingSphere();
          group.add(grassInst);
          innerGrassMeshes.push(grassInst);
        }
      }

      if (ch.reedCount > 0) {
        const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, ch.reedCount);
        for (let i = 0; i < ch.reedCount; i++) {
          const off = i * 5;
          const rx = ch.reedData[off];
          const ry = ch.reedData[off + 1];
          const rz = ch.reedData[off + 2];
          const rScale = ch.reedData[off + 3];
          const rYaw = ch.reedData[off + 4];
          _dummy.position.set(rx, ry, rz);
          _dummy.rotation.set(0, rYaw, 0);
          _dummy.scale.setScalar(rScale);
          _dummy.updateMatrix();
          reedInst.setMatrixAt(i, _dummy.matrix);
          washItems.push({
            mesh: reedInst,
            index: i,
            origX: rx,
            origY: ry,
            origZ: rz,
            curX: rx,
            curY: ry,
            curZ: rz,
            rotX: 0,
            rotY: rYaw,
            rotZ: 0,
            sx: rScale,
            sy: rScale,
            sz: rScale,
            groundY: ry,
            washable: ry <= 3.6,
            dragFactor: 1.05,
            washed: false,
          });
        }
        reedInst.instanceMatrix.needsUpdate = true;
        reedInst.computeBoundingSphere();
        group.add(reedInst);
      }
      continue;
    }

    // Outer macro chunk: prebuild 4 distinct opaque solid Nanites LOD2 micro-meshlets (fluffy, pine, palm, krummholz)
    let lod2FluffyMesh: THREE.InstancedMesh | null = null;
    let lod2PineMesh: THREE.InstancedMesh | null = null;
    let lod2PalmMesh: THREE.InstancedMesh | null = null;
    let lod2KrummholzMesh: THREE.InstancedMesh | null = null;

    if (ch.woodyCount > 0) {
      const fluffyIdxs: number[] = [];
      const pineIdxs: number[] = [];
      const palmIdxs: number[] = [];
      const krummholzIdxs: number[] = [];
      for (let i = 0; i < ch.woodyCount; i++) {
        const mc = Math.round(ch.woodyData[i * WOODY_STRIDE + 5]);
        if (mc === 5 || mc === 6) pineIdxs.push(i);
        else if (mc === 2 || mc === 4) palmIdxs.push(i);
        else if (mc === 7 || mc === 8 || mc === 9) krummholzIdxs.push(i);
        else fluffyIdxs.push(i);
      }

      const populateLod2 = (idxs: number[], geo: THREE.BufferGeometry, scaleMul: [number, number]) => {
        if (idxs.length === 0) return null;
        const mesh = new THREE.InstancedMesh(geo, lod2SolidMat, idxs.length);
        idxs.forEach((srcIdx, outIdx) => {
          const off = srcIdx * WOODY_STRIDE;
          const baseScale = ch.woodyData[off + 3];
          _dummy.position.set(ch.woodyData[off], ch.woodyData[off + 1], ch.woodyData[off + 2]);
          _dummy.rotation.set(0, ch.woodyData[off + 4], 0);
          _dummy.scale.set(baseScale * scaleMul[0], baseScale * scaleMul[1], baseScale * scaleMul[0]);
          _dummy.updateMatrix();
          mesh.setMatrixAt(outIdx, _dummy.matrix);
          _tint.setRGB(ch.woodyData[off + 6], ch.woodyData[off + 7], ch.woodyData[off + 8]);
          mesh.setColorAt(outIdx, _tint);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        macroForestGroup.add(mesh);
        return mesh;
      };

      lod2FluffyMesh = populateLod2(fluffyIdxs, lod2FluffyGeo, [1.12, 1.15]);
      lod2PineMesh = populateLod2(pineIdxs, lod2PineGeo, [1.14, 1.22]);
      lod2PalmMesh = populateLod2(palmIdxs, lod2PalmGeo, [1.18, 1.24]);
      lod2KrummholzMesh = populateLod2(krummholzIdxs, lod2KrummholzGeo, [0.85, 0.72]);
    }

    macroChunks.push({
      cx: ch.cx,
      cz: ch.cz,
      radius: ch.radius,
      woodyCount: ch.woodyCount,
      woodyData: ch.woodyData,
      grassCount: ch.grassCount,
      grassData: ch.grassData,
      reedCount: ch.reedCount,
      reedData: ch.reedData,
      lod2FluffyMesh,
      lod2PineMesh,
      lod2PalmMesh,
      lod2KrummholzMesh,
    });
  }

  // -------------------------------------------------------------------------
  // C. Pooled Dynamic LOD0 & LOD1 InstancedMeshes across all 10 morphologies
  // -------------------------------------------------------------------------
  const LOD0_TREE_CAP = 1400;
  const lod0WoodyPools = lod0WoodyAssets.map((asset) => {
    const bark = new THREE.InstancedMesh(asset.barkGeo, asset.barkMat, LOD0_TREE_CAP);
    const leaf = new THREE.InstancedMesh(asset.leafGeo, asset.leafMat, LOD0_TREE_CAP);
    bark.count = 0;
    leaf.count = 0;
    bark.frustumCulled = false;
    leaf.frustumCulled = false;
    macroForestGroup.add(bark);
    macroForestGroup.add(leaf);
    return { bark, leaf, count: 0 };
  });

  const LOD0_GRASS_CAP = 3800;
  const lod0MacroGrass = new THREE.InstancedMesh(grassGeo, grassMat, LOD0_GRASS_CAP);
  lod0MacroGrass.count = 0;
  lod0MacroGrass.frustumCulled = false;
  macroForestGroup.add(lod0MacroGrass);

  const LOD0_REED_CAP = 1800;
  const lod0MacroReed = new THREE.InstancedMesh(reedGeo, reedMat, LOD0_REED_CAP);
  lod0MacroReed.count = 0;
  lod0MacroReed.frustumCulled = false;
  macroForestGroup.add(lod0MacroReed);

  const LOD1_TREE_CAP = 4200;
  const lod1Pools = lod1Geos.map((g) => {
    const m = new THREE.InstancedMesh(g, lod1Mat, LOD1_TREE_CAP);
    m.count = 0;
    m.frustumCulled = false;
    macroForestGroup.add(m);
    return { mesh: m, count: 0 };
  });

  const LOD1_GRASS_CAP = 3200;
  const lod1MacroGrass = new THREE.InstancedMesh(grassGeo, grassMat, LOD1_GRASS_CAP);
  lod1MacroGrass.count = 0;
  lod1MacroGrass.frustumCulled = false;
  macroForestGroup.add(lod1MacroGrass);

  const setLod2Visible = (ch: MacroChunkRuntime, vis: boolean) => {
    if (ch.lod2FluffyMesh) ch.lod2FluffyMesh.visible = vis;
    if (ch.lod2PineMesh) ch.lod2PineMesh.visible = vis;
    if (ch.lod2PalmMesh) ch.lod2PalmMesh.visible = vis;
    if (ch.lod2KrummholzMesh) ch.lod2KrummholzMesh.visible = vis;
  };

  function streamNanitesLods(cam: THREE.Camera) {
    cam.updateMatrixWorld();
    _projScreenMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMat);

    const camX = cam.position.x;
    const camZ = cam.position.z;

    for (let s = 0; s < lod0WoodyPools.length; s++) lod0WoodyPools[s].count = 0;
    for (let s = 0; s < lod1Pools.length; s++) lod1Pools[s].count = 0;
    let g0 = 0;
    let r0 = 0;
    let g1 = 0;

    for (let c = 0; c < macroChunks.length; c++) {
      const ch = macroChunks[c];
      const distCenter = Math.hypot(ch.cx - camX, ch.cz - camZ);
      const distEdge = Math.max(0, distCenter - ch.radius);

      _chunkSphere.center.set(ch.cx, 480, ch.cz);
      _chunkSphere.radius = ch.radius + 2400; // Vertical allowance up to 4320m peaks
      const inFrustum = _frustum.intersectsSphere(_chunkSphere);

      if (!inFrustum) {
        setLod2Visible(ch, false);
        continue;
      }

      const tier = selectChunkLodTier(distEdge, false);
      if (tier === -1) {
        setLod2Visible(ch, false);
        continue;
      }

      if (tier === 0) {
        setLod2Visible(ch, false);
        for (let i = 0; i < ch.woodyCount; i++) {
          const off = i * WOODY_STRIDE;
          const sp = Math.max(0, Math.min(9, Math.round(ch.woodyData[off + 5])));
          const pool = lod0WoodyPools[sp];
          if (pool.count < LOD0_TREE_CAP) {
            _dummy.position.set(ch.woodyData[off], ch.woodyData[off + 1], ch.woodyData[off + 2]);
            _dummy.rotation.set(0, ch.woodyData[off + 4], 0);
            _dummy.scale.setScalar(ch.woodyData[off + 3]);
            _dummy.updateMatrix();
            pool.bark.setMatrixAt(pool.count, _dummy.matrix);
            pool.leaf.setMatrixAt(pool.count, _dummy.matrix);
            _tint.setRGB(ch.woodyData[off + 6], ch.woodyData[off + 7], ch.woodyData[off + 8]);
            pool.leaf.setColorAt(pool.count, _tint);
            pool.count++;
          }
        }
        const grassStride = ch.grassCount > 2000 ? 3 : 1;
        for (let i = 0; i < ch.grassCount && g0 < LOD0_GRASS_CAP; i += grassStride) {
          const off = i * 6;
          const gx = ch.grassData[off];
          const gz = ch.grassData[off + 2];
          if ((gx - camX) * (gx - camX) + (gz - camZ) * (gz - camZ) > 280 * 280) continue;
          const s = 0.85 + ((i * 17) % 36) * 0.01;
          _dummy.position.set(gx, ch.grassData[off + 1], gz);
          _dummy.rotation.set(0, ch.grassData[off + 4], 0);
          _dummy.scale.set(s, s * 1.05, s);
          _dummy.updateMatrix();
          lod0MacroGrass.setMatrixAt(g0, _dummy.matrix);
          g0++;
        }
        for (let i = 0; i < ch.reedCount && r0 < LOD0_REED_CAP; i++) {
          const off = i * 5;
          _dummy.position.set(ch.reedData[off], ch.reedData[off + 1], ch.reedData[off + 2]);
          _dummy.rotation.set(0, ch.reedData[off + 4], 0);
          _dummy.scale.setScalar(ch.reedData[off + 3]);
          _dummy.updateMatrix();
          lod0MacroReed.setMatrixAt(r0, _dummy.matrix);
          r0++;
        }
      } else if (tier === 1) {
        setLod2Visible(ch, false);
        for (let i = 0; i < ch.woodyCount; i++) {
          const off = i * WOODY_STRIDE;
          const sp = Math.max(0, Math.min(9, Math.round(ch.woodyData[off + 5])));
          const pool = lod1Pools[sp];
          if (pool.count < LOD1_TREE_CAP) {
            _dummy.position.set(ch.woodyData[off], ch.woodyData[off + 1], ch.woodyData[off + 2]);
            _dummy.rotation.set(0, ch.woodyData[off + 4], 0);
            _dummy.scale.setScalar(ch.woodyData[off + 3]);
            _dummy.updateMatrix();
            _tint.setRGB(ch.woodyData[off + 6], ch.woodyData[off + 7], ch.woodyData[off + 8]);
            pool.mesh.setMatrixAt(pool.count, _dummy.matrix);
            pool.mesh.setColorAt(pool.count, _tint);
            pool.count++;
          }
        }
        const turfStep = 8;
        for (let i = 0; i < ch.grassCount && g1 < LOD1_GRASS_CAP; i += turfStep) {
          const off = i * 6;
          const s = 0.85 + ((i * 13) % 30) * 0.01;
          _dummy.position.set(ch.grassData[off], ch.grassData[off + 1], ch.grassData[off + 2]);
          _dummy.rotation.set(0, ch.grassData[off + 4], 0);
          _dummy.scale.set(s, s * 1.05, s);
          _dummy.updateMatrix();
          lod1MacroGrass.setMatrixAt(g1, _dummy.matrix);
          g1++;
        }
      } else {
        setLod2Visible(ch, true);
      }
    }

    lod0WoodyPools.forEach((p) => {
      p.bark.count = p.count;
      p.leaf.count = p.count;
      if (p.count > 0) {
        p.bark.instanceMatrix.needsUpdate = true;
        p.leaf.instanceMatrix.needsUpdate = true;
        if (p.leaf.instanceColor) p.leaf.instanceColor.needsUpdate = true;
      }
    });
    lod0MacroGrass.count = g0;
    if (g0 > 0) lod0MacroGrass.instanceMatrix.needsUpdate = true;
    lod0MacroReed.count = r0;
    if (r0 > 0) lod0MacroReed.instanceMatrix.needsUpdate = true;

    lod1Pools.forEach((p) => {
      p.mesh.count = p.count;
      if (p.count > 0) {
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    });
    lod1MacroGrass.count = g1;
    if (g1 > 0) lod1MacroGrass.instanceMatrix.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // D. Volumetric Faceted 3D Granite Boulders & Fallen Driftwood along SAR + Canyon
  // -------------------------------------------------------------------------
  const rockTex = createRockTexture(anisotropy);
  texturesToDispose.push(rockTex.map, rockTex.normalMap);
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex.map,
    normalMap: rockTex.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.04,
  });
  materialsToDispose.push(rockMat);

  const rockRng = createRng(8888);
  const rockColor = new THREE.Color();
  [11, 22, 33].forEach((seed, variantIdx) => {
    const rockGeo = buildFluvialBoulderGeometry(seed, 1, 0.65);
    geometriesToDispose.push(rockGeo);
    const sarCount = 46;
    const canyonCount = 34;
    const totalCount = sarCount + canyonCount;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, totalCount);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;
    rockInst.frustumCulled = false;

    const curveAmp =
      scenario.id === 'urban_flood' ? 2.5 : scenario.id === 'mountain_flash' ? 4.5 : 4.0;
    const curveFreq =
      scenario.id === 'urban_flood' ? 0.045 : scenario.id === 'mountain_flash' ? 0.065 : 0.05;

    let placed = 0;
    // 1) SAR corridor thick 3D river granite boulders along widened dry banks
    for (let i = 0; i < sarCount * 4 && placed < sarCount; i++) {
      const side = (i + variantIdx) % 2 === 0 ? 1 : -1;
      const x = randRange(rockRng, -92, 92);
      const isWaterline = i % 3 === 0;
      const dist = isWaterline ? randRange(rockRng, 1.0, 3.6) : randRange(rockRng, 3.2, 28);
      const curveOffset = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      const z = curveOffset + side * (hw + dist);
      if (!isClearOfStructures(x, z)) continue;
      const y = sampleMacroTerrainMeshY(x, z, scenario).y;
      if (y < 0.2) continue;
      const sx = randRange(rockRng, 0.72, 1.65);
      const sy = sx * randRange(rockRng, 0.90, 1.28);
      const sz = sx * randRange(rockRng, 0.78, 1.18);

      const flowYaw = isWaterline
        ? -Math.atan2(curveAmp * curveFreq * Math.cos(x * curveFreq), 1) + randRange(rockRng, -0.25, 0.25)
        : randRange(rockRng, 0, Math.PI * 2);

      const rx = randRange(rockRng, -0.14, 0.14);
      const rz = randRange(rockRng, -0.14, 0.14);
      const rockY = y - sy * 0.04;
      _dummy.position.set(x, rockY, z);
      _dummy.rotation.set(rx, flowYaw, rz);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      rockInst.setMatrixAt(placed, _dummy.matrix);
      washItems.push({
        mesh: rockInst,
        index: placed,
        origX: x,
        origY: rockY,
        origZ: z,
        curX: x,
        curY: rockY,
        curZ: z,
        rotX: rx,
        rotY: flowYaw,
        rotZ: rz,
        sx,
        sy,
        sz,
        groundY: y,
        washable: y <= 3.6,
        dragFactor: 0.72,
        washed: false,
      });

      rockColor.setHSL(0.58, 0.04, randRange(rockRng, 0.68, 1.02));
      rockInst.setColorAt(placed, rockColor);
      placed++;
    }

    // 2) Dam Canyon rim & upper gorge thick 3D granite boulders
    for (let i = 0; i < canyonCount * 5 && placed < totalCount; i++) {
      const x = randRange(rockRng, -2280, -1760);
      const z = randRange(rockRng, -480, 320);
      if (isInsideDamClearance(x, z, scenario)) continue;
      if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;
      const coastX = macroCoastlineX(z, scenario.id);
      if (x >= coastX - 10) continue;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      if (Math.abs(z - cz) < hw + 5) continue;

      const { y, slope } = sampleMacroTerrainMeshY(x, z, scenario);
      if (y < 346 || slope > 0.72) continue;
      const sx = randRange(rockRng, 2.4, 6.2);
      const sy = sx * randRange(rockRng, 0.90, 1.24);
      const sz = sx * randRange(rockRng, 0.80, 1.18);

      _dummy.position.set(x, y - sy * 0.07, z);
      _dummy.rotation.set(
        randRange(rockRng, -0.16, 0.16),
        randRange(rockRng, 0, Math.PI * 2),
        randRange(rockRng, -0.16, 0.16)
      );
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      rockInst.setMatrixAt(placed, _dummy.matrix);

      rockColor.setHSL(0.58, 0.04, randRange(rockRng, 0.62, 0.96));
      rockInst.setColorAt(placed, rockColor);
      placed++;
    }

    rockInst.count = placed;
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    group.add(rockInst);
  });

  const logGeo = buildGnarledTrunkGeometry(2.6, 0.22, 991, true);
  geometriesToDispose.push(logGeo);
  const logMat = new THREE.MeshStandardMaterial({
    map: willowBark.map,
    normalMap: willowBark.normalMap,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  materialsToDispose.push(logMat);

  const logInst = new THREE.InstancedMesh(logGeo, logMat, 18);
  logInst.castShadow = true;
  logInst.receiveShadow = true;
  const logRng = createRng(991);
  let lPlaced = 0;
  for (let i = 0; i < 60 && lPlaced < 18; i++) {
    const x = randRange(logRng, -76, 76);
    const side = i % 2 === 0 ? 1 : -1;
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(logRng, 1.6, 14));
    if (!isClearOfStructures(x, z)) continue;
    const y = groundHeightAt(x, z, scenario);
    if (y < 0.15) continue;
    const lrx = randRange(logRng, -0.08, 0.08);
    const lry = randRange(logRng, 0, Math.PI);
    const lrz = randRange(logRng, -0.1, 0.1);
    const lScale = randRange(logRng, 0.75, 1.25);
    const ly = y + 0.04;
    _dummy.position.set(x, ly, z);
    _dummy.rotation.set(lrx, lry, lrz);
    _dummy.scale.setScalar(lScale);
    _dummy.updateMatrix();
    logInst.setMatrixAt(lPlaced, _dummy.matrix);
    washItems.push({
      mesh: logInst,
      index: lPlaced,
      origX: x,
      origY: ly,
      origZ: z,
      curX: x,
      curY: ly,
      curZ: z,
      rotX: lrx,
      rotY: lry,
      rotZ: lrz,
      sx: lScale,
      sy: lScale,
      sz: lScale,
      groundY: y,
      washable: y <= 4.2,
      dragFactor: 1.0,
      washed: false,
    });
    lPlaced++;
  }
  logInst.count = lPlaced;
  logInst.instanceMatrix.needsUpdate = true;
  logInst.computeBoundingSphere();
  group.add(logInst);

  // -------------------------------------------------------------------------
  // Entire Landmass Hero Forest: 1,000 Daraxt 1 (Oak) + 1,000 Daraxt 2 (Pine) at 1.5x scale
  // Grounded strictly on exact dry terrain triangles outside water, coast & dam clearance
  // -------------------------------------------------------------------------
  const heroTrees = generateHeroWorldTrees(scenario);
  const heroOaks = heroTrees.filter((t) => t.species === 'oak');
  const heroPines = heroTrees.filter((t) => t.species === 'pine');

  const worldOakTrunk = new THREE.InstancedMesh(
    oakGeo.barkGeometry,
    oakBarkMat,
    Math.max(1, heroOaks.length)
  );
  const worldOakLeaf = new THREE.InstancedMesh(
    oakGeo.leafGeometry,
    oakLeafMat,
    Math.max(1, heroOaks.length)
  );
  worldOakTrunk.castShadow = true;
  worldOakTrunk.receiveShadow = true;
  worldOakLeaf.castShadow = true;
  worldOakLeaf.receiveShadow = true;
  worldOakTrunk.frustumCulled = false;
  worldOakLeaf.frustumCulled = false;

  heroOaks.forEach((t, idx) => {
    _dummy.position.set(t.x, t.y, t.z);
    _dummy.rotation.set(t.rotX, t.rotY, t.rotZ);
    _dummy.scale.setScalar(t.scale);
    _dummy.updateMatrix();
    worldOakTrunk.setMatrixAt(idx, _dummy.matrix);
    worldOakLeaf.setMatrixAt(idx, _dummy.matrix);
    _tint.setRGB(t.tintR, t.tintG, t.tintB);
    worldOakLeaf.setColorAt(idx, _tint);
  });
  worldOakTrunk.count = heroOaks.length;
  worldOakLeaf.count = heroOaks.length;
  worldOakTrunk.instanceMatrix.needsUpdate = true;
  worldOakLeaf.instanceMatrix.needsUpdate = true;
  if (worldOakLeaf.instanceColor) worldOakLeaf.instanceColor.needsUpdate = true;
  worldOakTrunk.computeBoundingSphere();
  worldOakLeaf.computeBoundingSphere();
  group.add(worldOakTrunk);
  group.add(worldOakLeaf);

  const worldPineTrunk = new THREE.InstancedMesh(
    alpinePineGeo.barkGeometry,
    pineBarkMat,
    Math.max(1, heroPines.length)
  );
  const worldPineLeaf = new THREE.InstancedMesh(
    alpinePineGeo.leafGeometry,
    pineLeafMat,
    Math.max(1, heroPines.length)
  );
  worldPineTrunk.castShadow = true;
  worldPineTrunk.receiveShadow = true;
  worldPineLeaf.castShadow = true;
  worldPineLeaf.receiveShadow = true;
  worldPineTrunk.frustumCulled = false;
  worldPineLeaf.frustumCulled = false;

  heroPines.forEach((t, idx) => {
    _dummy.position.set(t.x, t.y, t.z);
    _dummy.rotation.set(t.rotX, t.rotY, t.rotZ);
    _dummy.scale.setScalar(t.scale);
    _dummy.updateMatrix();
    worldPineTrunk.setMatrixAt(idx, _dummy.matrix);
    worldPineLeaf.setMatrixAt(idx, _dummy.matrix);
    _tint.setRGB(t.tintR, t.tintG, t.tintB);
    worldPineLeaf.setColorAt(idx, _tint);
  });
  worldPineTrunk.count = heroPines.length;
  worldPineLeaf.count = heroPines.length;
  worldPineTrunk.instanceMatrix.needsUpdate = true;
  worldPineLeaf.instanceMatrix.needsUpdate = true;
  if (worldPineLeaf.instanceColor) worldPineLeaf.instanceColor.needsUpdate = true;
  worldPineTrunk.computeBoundingSphere();
  worldPineLeaf.computeBoundingSphere();
  group.add(worldPineTrunk);
  group.add(worldPineLeaf);

  const heroTreeTotal = Math.min(HERO_TREES_PER_SPECIES, heroOaks.length) +
    Math.min(HERO_TREES_PER_SPECIES, heroPines.length);

  const dirtyMeshes = new Set<THREE.InstancedMesh>();

  return {
    group,
    totalFloraCount: plan.grandTotal + heroTreeTotal,
    treesAndShrubsCount: plan.treesAndShrubsTotal + heroTreeTotal,
    vegetationPlan: plan,
    setRefractionPass: (inRefraction: boolean) => {
      macroForestGroup.visible = !inRefraction;
      for (let i = 0; i < innerGrassMeshes.length; i++) {
        innerGrassMeshes[i].visible = !inRefraction;
      }
    },
    updateFloodWash: (
      surgeWaveX: number | null,
      floodWaterRiseM: number,
      flowSpeed: number,
      elapsed: number,
      dt: number
    ) => {
      if (floodWaterRiseM <= 0.35 || dt <= 0) return;
      const frontX = surgeWaveX ?? 9999;
      dirtyMeshes.clear();
      for (let i = 0; i < washItems.length; i++) {
        const item = washItems[i];
        if (!item.washable) continue;
        if (item.curX > frontX + 4.0) continue;
        if (!item.washed && item.groundY > floodWaterRiseM + 0.35) continue;

        item.washed = true;
        const speed = (flowSpeed * 1.05 + floodWaterRiseM * 1.15) * item.dragFactor;
        item.curX = Math.min(820, item.curX + speed * dt);
        const targetCz = macroRiverCenterZ(item.curX, scenario.id);
        const relZ = item.curZ - targetCz;
        item.curZ = targetCz + relZ * (1 - Math.min(0.4, dt * 0.18));
        const bob = Math.sin(elapsed * 3.8 + i * 1.3) * 0.22;
        item.curY = Math.max(0.12, floodWaterRiseM * 0.78 + bob);
        item.rotX += dt * 0.85 * item.dragFactor;
        item.rotZ += dt * 0.55 * item.dragFactor;

        _dummy.position.set(item.curX, item.curY, item.curZ);
        _dummy.rotation.set(item.rotX, item.rotY, item.rotZ);
        _dummy.scale.set(item.sx, item.sy, item.sz);
        _dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, _dummy.matrix);
        dirtyMeshes.add(item.mesh);
      }
      dirtyMeshes.forEach((m) => {
        m.instanceMatrix.needsUpdate = true;
      });
    },
    resetFloodWash: () => {
      dirtyMeshes.clear();
      for (let i = 0; i < washItems.length; i++) {
        const item = washItems[i];
        if (!item.washed) continue;
        item.washed = false;
        item.curX = item.origX;
        item.curY = item.origY;
        item.curZ = item.origZ;
        _dummy.position.set(item.origX, item.origY, item.origZ);
        _dummy.rotation.set(item.rotX, item.rotY, item.rotZ);
        _dummy.scale.set(item.sx, item.sy, item.sz);
        _dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, _dummy.matrix);
        dirtyMeshes.add(item.mesh);
      }
      dirtyMeshes.forEach((m) => {
        m.instanceMatrix.needsUpdate = true;
      });
    },
    update: (
      elapsed: number,
      windSpeedMps: number,
      activeCamera?: THREE.Camera,
      windAngleRad = 0.72
    ) => {
      wind.uTime.value = elapsed;
      wind.uWindSpeed.value = windSpeedMps;
      wind.uWindDir.value.set(Math.cos(windAngleRad), Math.sin(windAngleRad)).normalize();

      if (activeCamera) {
        activeCamera.getWorldDirection(_curCamDir);
        const movedSq = activeCamera.position.distanceToSquared(lastLodCamPos);
        const turnedDot = _curCamDir.dot(lastLodCamDir);
        if (movedSq > 144 || turnedDot < 0.994) {
          lastLodCamPos.copy(activeCamera.position);
          lastLodCamDir.copy(_curCamDir);
          streamNanitesLods(activeCamera);
        }
      }
    },
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
      texturesToDispose.forEach((t) => t.dispose());
    },
  };
}
