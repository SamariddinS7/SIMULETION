/**
 * Material Maker-inspired procedural PBR texture & material synthesis.
 * Generates seamless tileable Albedo (SRGB), Tangent Normal, Roughness, and Height maps
 * entirely on HTML5 Canvas with zero external assets.
 */
import * as THREE from 'three';
import { cellularF1Tile2D, valueNoise2D } from '../sim/proceduralNoise';

export interface ProceduralPbrMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((dx * invLen) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates seamless stratified limestone/basalt rock PBR maps for Transvoxel caves & debris.
 */
export function createStratifiedCaveRockPbr(
  size = 256,
  anisotropy = 4,
  seed = 712
): ProceduralPbrMapSet {
  const height = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Seamless periodic strata bands + cellular fractures + fine micro grain
      const cell = cellularF1Tile2D(u, v, 8, seed);
      const cellFine = cellularF1Tile2D(u, v, 16, seed + 53);
      const warpAngle = (u + v) * Math.PI * 2;
      const strataWave = Math.sin(v * Math.PI * 10 + Math.sin(warpAngle * 2) * 0.9) * 0.5 + 0.5;
      const micro = valueNoise2D(u * 24, v * 24, seed + 131) * 0.5 + 0.5;
      const crack = Math.max(0, Math.min(1, 1.0 - cell * 1.15));

      const h = Math.max(
        0,
        Math.min(1, 0.42 * strataWave + 0.30 * (1 - cellFine) + 0.16 * micro + 0.12 * (1 - crack))
      );
      height[y * size + x] = h;

      // Height-based blending: deep crevices dark moss/slate, ridges warm weathered limestone
      const mineralBand = Math.sin(v * Math.PI * 6 + cell * 2.1) * 0.5 + 0.5;
      const mossMask = Math.max(0, Math.min(1, (0.44 - h) * 3.0)) * 0.35;
      const baseR = 92 + h * 76 + mineralBand * 16 - mossMask * 28;
      const baseG = 94 + h * 70 + mineralBand * 10 + mossMask * 14;
      const baseB = 96 + h * 58 - mineralBand * 6 - mossMask * 22;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(24, Math.min(240, baseR * (0.72 + 0.28 * (1 - crack)))));
      aImg.data[idx + 1] = Math.round(Math.max(24, Math.min(240, baseG * (0.72 + 0.28 * (1 - crack)))));
      aImg.data[idx + 2] = Math.round(Math.max(24, Math.min(240, baseB * (0.72 + 0.28 * (1 - crack)))));
      aImg.data[idx + 3] = 255;

      // Damp crevices slightly glossier than dry powdery ridges
      const roughVal = Math.round(Math.max(96, Math.min(245, 168 + h * 68 - crack * 55)));
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      const bumpVal = Math.round(h * 255);
      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.max(1, anisotropy);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.max(1, anisotropy);
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  const normalMap = buildNormalFromHeight(height, size, 3.8);
  normalMap.anisotropy = Math.max(1, anisotropy);

  return {
    map,
    normalMap,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates radial soft alpha particle sprite texture (for Effekseer-style smoke, fire, sparks).
 */
export function createSoftParticleTexture(
  kind: 'smoke' | 'fire' | 'spark' | 'ring',
  size = 128
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  ctx.clearRect(0, 0, size, size);
  if (kind === 'smoke') {
    const g = ctx.createRadialGradient(half, half, 4, half, half, half);
    g.addColorStop(0, 'rgba(240, 240, 242, 0.85)');
    g.addColorStop(0.38, 'rgba(180, 184, 190, 0.55)');
    g.addColorStop(0.72, 'rgba(120, 126, 134, 0.18)');
    g.addColorStop(1, 'rgba(90, 96, 104, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (kind === 'fire') {
    const g = ctx.createRadialGradient(half, half, 2, half, half, half);
    g.addColorStop(0, 'rgba(255, 252, 224, 1.0)');
    g.addColorStop(0.28, 'rgba(255, 190, 68, 0.92)');
    g.addColorStop(0.62, 'rgba(238, 86, 22, 0.48)');
    g.addColorStop(1, 'rgba(120, 18, 6, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else if (kind === 'spark') {
    const g = ctx.createRadialGradient(half, half, 1, half, half, half * 0.72);
    g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.45, 'rgba(255, 214, 110, 0.8)');
    g.addColorStop(1, 'rgba(255, 120, 20, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.strokeStyle = 'rgba(255, 232, 185, 0.9)';
    ctx.lineWidth = size * 0.09;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
