import * as THREE from 'three';

export type PbrMaterialKind =
  | 'roof_tile'
  | 'wood'
  | 'stone'
  | 'concrete'
  | 'wet_soil';

export const PBR_MATERIAL_KINDS: readonly PbrMaterialKind[] = [
  'roof_tile',
  'wood',
  'stone',
  'concrete',
  'wet_soil',
] as const;

export interface PbrTextureTriplet {
  kind: PbrMaterialKind;
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  source: 'procedural' | 'material_maker';
  repeatX: number;
  repeatY: number;
}

export interface MaterialBinding {
  kind: PbrMaterialKind;
  material: THREE.MeshStandardMaterial;
  channels: {
    albedo: boolean;
    normal: boolean;
    roughness: boolean;
  };
  onSwap?: (triplet: PbrTextureTriplet) => void;
}

export interface PbrMaterialSuite {
  triplets: Record<PbrMaterialKind, PbrTextureTriplet>;
  bindMaterial: (
    kind: PbrMaterialKind,
    material: THREE.MeshStandardMaterial,
    options?: {
      albedo?: boolean;
      normal?: boolean;
      roughness?: boolean;
      normalScale?: number;
      onSwap?: (triplet: PbrTextureTriplet) => void;
    }
  ) => THREE.MeshStandardMaterial;
  setAnisotropy: (anisotropy: number) => void;
  applyManifestOverrides: (manifestUrl?: string) => Promise<PbrMaterialKind[]>;
  dispose: () => void;
}

export interface TextureManifestOverrideEntry {
  albedo?: string;
  normal?: string;
  roughness?: string;
}

export interface TextureOverrideManifest {
  version: number;
  overrides?: Partial<Record<PbrMaterialKind, boolean | TextureManifestOverrideEntry>>;
}

// ============================================================================
// Periodic (Seamlessly Tileable) Deterministic Math Helpers
// ============================================================================

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrapMod(n: number, period: number): number {
  const r = n % period;
  return r < 0 ? r + period : r;
}

function hash2Periodic(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const wx = wrapMod(ix, periodX);
  const wy = wrapMod(iy, periodY);
  let h = (wx * 374761393 + wy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function valueNoisePeriodic(
  u: number,
  v: number,
  freqX: number,
  freqY: number,
  seed: number
): number {
  const fx = u * freqX;
  const fy = v * freqY;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);

  const n00 = hash2Periodic(ix, iy, freqX, freqY, seed);
  const n10 = hash2Periodic(ix + 1, iy, freqX, freqY, seed);
  const n01 = hash2Periodic(ix, iy + 1, freqX, freqY, seed);
  const n11 = hash2Periodic(ix + 1, iy + 1, freqX, freqY, seed);

  return lerp(lerp(n00, n10, ux), lerp(n01, n11, ux), uy);
}

function fbmPeriodic(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoisePeriodic(u, v, freq, freq, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

interface RawPbrBuffers {
  size: number;
  albedo: Uint8Array;
  roughness: Uint8Array;
  height: Float32Array;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number
): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = wrapMod(y - 1, size);
    const yp = wrapMod(y + 1, size);
    for (let x = 0; x < size; x++) {
      const xm = wrapMod(x - 1, size);
      const xp = wrapMod(x + 1, size);

      const hTL = height[ym * size + xm];
      const hT = height[ym * size + x];
      const hTR = height[ym * size + xp];
      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hBL = height[yp * size + xm];
      const hB = height[yp * size + x];
      const hBR = height[yp * size + xp];

      // Sobel gradient for crisp tangent normals
      const dX = hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL);
      const dY = hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR);

      // Invert X and match OpenGL tangent space (+Y up in canvas image coordinates)
      let nx = -dX * strength;
      let ny = dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function rgbaBufferToCanvasTexture(
  rgba: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  imgData.data.set(rgba);
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createTripletFromBuffers(
  kind: PbrMaterialKind,
  buffers: RawPbrBuffers,
  normalStrength: number,
  anisotropy: number,
  repeatX: number,
  repeatY: number
): PbrTextureTriplet {
  const normalRgba = buildNormalFromHeight(buffers.height, buffers.size, normalStrength);
  const map = rgbaBufferToCanvasTexture(
    buffers.albedo,
    buffers.size,
    THREE.SRGBColorSpace,
    anisotropy,
    repeatX,
    repeatY
  );
  const normalMap = rgbaBufferToCanvasTexture(
    normalRgba,
    buffers.size,
    THREE.NoColorSpace,
    anisotropy,
    repeatX,
    repeatY
  );
  const roughnessMap = rgbaBufferToCanvasTexture(
    buffers.roughness,
    buffers.size,
    THREE.NoColorSpace,
    anisotropy,
    repeatX,
    repeatY
  );

  return {
    kind,
    map,
    normalMap,
    roughnessMap,
    source: 'procedural',
    repeatX,
    repeatY,
  };
}

// ============================================================================
// 1. Tom Cherepitsasi (Roof Tile) — overlapping curved tiles + weathered joints
// ============================================================================

function generateRoofTileBuffers(size: number): RawPbrBuffers {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const cols = 8;
  const rows = 8;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * rows;
    const row = Math.floor(rowF);
    const rv = rowF - row;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Stagger alternate courses by half tile
      const stagger = (row % 2) * 0.5;
      const colF = u * cols + stagger;
      const col = Math.floor(colF);
      const cu = colF - col;

      // Per-tile deterministic tint & tilt variation
      const tileSeed = hash2Periodic(col, row, cols, rows, 11);
      const grit = fbmPeriodic(u, v, 16, 4, 19);
      const lichen = smoothstep(0.68, 0.88, fbmPeriodic(u, v, 8, 3, 27));

      // Barrel profile across X + beveled step lip across bottom of each row
      const arch = Math.sin(clamp01((cu - 0.04) / 0.92) * Math.PI);
      const seamX = smoothstep(0.0, 0.075, cu) * smoothstep(1.0, 0.925, cu);
      const overlapStep = 1 - smoothstep(0.84, 0.98, rv);
      const topShadow = smoothstep(0.0, 0.18, rv);

      const hVal = (0.18 + arch * 0.62 * seamX) * (0.45 + 0.55 * (1 - rv * 0.35)) * overlapStep + grit * 0.06;
      const pIdx = y * size + x;
      height[pIdx] = hVal;

      // Keep base albedo bright warm-mineral so per-instance roofHex multiplies crisply
      const ao = lerp(0.54, 1.0, topShadow * (0.45 + 0.55 * seamX));
      const shade = ao * lerp(0.88, 1.04, tileSeed) * lerp(0.92, 1.05, grit) * (0.86 + arch * 0.16);
      const rCol = clamp01(shade * lerp(0.95, 0.72, lichen * 0.35));
      const gCol = clamp01(shade * lerp(0.92, 0.76, lichen * 0.25));
      const bCol = clamp01(shade * lerp(0.89, 0.66, lichen * 0.4));

      const roughVal = clamp01(0.58 + (1 - arch) * 0.22 + (1 - seamX) * 0.14 + lichen * 0.16 + (grit - 0.5) * 0.12);

      const i = pIdx * 4;
      albedo[i] = Math.round(rCol * 255);
      albedo[i + 1] = Math.round(gCol * 255);
      albedo[i + 2] = Math.round(bCol * 255);
      albedo[i + 3] = 255;

      const rByte = Math.round(roughVal * 255);
      roughness[i] = rByte;
      roughness[i + 1] = rByte;
      roughness[i + 2] = rByte;
      roughness[i + 3] = 255;
    }
  }

  return { size, albedo, roughness, height };
}

// ============================================================================
// 2. Yog'och (Wood) — staggered timber planks, wood grain & beveled grooves
// ============================================================================

function generateWoodBuffers(size: number): RawPbrBuffers {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const plankRows = 8;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * plankRows;
    const row = Math.floor(rowF);
    const rv = rowF - row;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Stagger end-joints between boards (2 boards per row)
      const boardOffset = hash2Periodic(row, 3, plankRows, 4, 41) * 0.7;
      const colF = (u + boardOffset) * 2;
      const col = Math.floor(colF);
      const cu = colF - col;

      const boardSeed = hash2Periodic(col, row, 2, plankRows, 53);

      // Wood grain fiber along X with gentle warp + annual ring banding
      const warp = fbmPeriodic(u, v + boardSeed * 0.37, 4, 3, 61) * 0.14;
      const rings = Math.sin((rv * 4.5 + warp * 9.0 + boardSeed * 6.28) * Math.PI * 2) * 0.5 + 0.5;
      const fineFiber = valueNoisePeriodic(u, v, 8, 64, 73);

      // Occasional tight wood knot
      const knotU = wrapMod(cu - 0.52, 1.0) - 0.5;
      const knotV = rv - 0.5;
      const knotDist = Math.hypot(knotU * 2.2, knotV * 1.1);
      const knotMask = smoothstep(0.16, 0.02, knotDist) * (boardSeed > 0.62 ? 1 : 0);

      // Beveled plank seams on X & Y edges
      const bevelY = smoothstep(0.0, 0.055, rv) * smoothstep(1.0, 0.945, rv);
      const bevelX = smoothstep(0.0, 0.018, cu) * smoothstep(1.0, 0.982, cu);
      const seam = bevelY * bevelX;

      const hVal = seam * (0.62 + rings * 0.2 + fineFiber * 0.14 - knotMask * 0.12);
      const pIdx = y * size + x;
      height[pIdx] = hVal;

      const tone = lerp(0.84, 1.05, boardSeed) * lerp(0.84, 1.06, rings) * lerp(0.91, 1.04, fineFiber);
      const seamDark = lerp(0.42, 1.0, seam);
      const knotDark = lerp(1.0, 0.45, knotMask);

      // Natural warm oak-cedar base (works both untinted and multiplied)
      const rCol = clamp01(0.76 * tone * seamDark * knotDark);
      const gCol = clamp01(0.6 * tone * seamDark * knotDark);
      const bCol = clamp01(0.44 * tone * seamDark * knotDark);

      const roughVal = clamp01(0.62 + (1 - rings) * 0.16 + (1 - seam) * 0.22 + knotMask * 0.12);

      const i = pIdx * 4;
      albedo[i] = Math.round(rCol * 255);
      albedo[i + 1] = Math.round(gCol * 255);
      albedo[i + 2] = Math.round(bCol * 255);
      albedo[i + 3] = 255;

      const rByte = Math.round(roughVal * 255);
      roughness[i] = rByte;
      roughness[i + 1] = rByte;
      roughness[i + 2] = rByte;
      roughness[i + 3] = 255;
    }
  }

  return { size, albedo, roughness, height };
}

// ============================================================================
// 3. Tosh (Stone) — coursed ashlar stone masonry + mineral grain + mortar
// ============================================================================

function generateStoneBuffers(size: number): RawPbrBuffers {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const rows = 6;
  const cols = 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * rows;
    const row = Math.floor(rowF);
    const rv = rowF - row;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const stagger = (row % 2) * 0.5;
      const colF = u * cols + stagger;
      const col = Math.floor(colF);
      const cu = colF - col;

      const blockSeed = hash2Periodic(col, row, cols, rows, 101);
      const warp = (fbmPeriodic(u, v, 12, 3, 113) - 0.5) * 0.045;

      const edgeX = smoothstep(0.03, 0.11, cu + warp) * smoothstep(0.97, 0.89, cu + warp);
      const edgeY = smoothstep(0.04, 0.14, rv + warp) * smoothstep(0.96, 0.86, rv + warp);
      const blockMask = edgeX * edgeY;

      const crystal = fbmPeriodic(u, v, 16, 4, 127);
      const speckle = valueNoisePeriodic(u, v, 48, 48, 139);
      const faceRelief = crystal * 0.55 + speckle * 0.25;

      const hVal = lerp(0.12, 0.58 + faceRelief * 0.42, blockMask);
      const pIdx = y * size + x;
      height[pIdx] = hVal;

      const blockShade = lerp(0.58, 0.84, blockSeed) * lerp(0.84, 1.12, crystal) * lerp(0.9, 1.06, speckle);
      const warmShift = (blockSeed - 0.5) * 0.06;
      const stoneR = clamp01(blockShade * (1 + warmShift));
      const stoneG = clamp01(blockShade * (1 + warmShift * 0.3));
      const stoneB = clamp01(blockShade * (1 - warmShift * 0.7));

      const mortarVal = 0.42 + (speckle - 0.5) * 0.08;
      const rCol = lerp(mortarVal * 0.96, stoneR, blockMask);
      const gCol = lerp(mortarVal * 0.94, stoneG, blockMask);
      const bCol = lerp(mortarVal * 0.88, stoneB, blockMask);

      const roughVal = lerp(0.95, clamp01(0.68 + (1 - crystal) * 0.22), blockMask);

      const i = pIdx * 4;
      albedo[i] = Math.round(rCol * 255);
      albedo[i + 1] = Math.round(gCol * 255);
      albedo[i + 2] = Math.round(bCol * 255);
      albedo[i + 3] = 255;

      const rByte = Math.round(roughVal * 255);
      roughness[i] = rByte;
      roughness[i + 1] = rByte;
      roughness[i + 2] = rByte;
      roughness[i + 3] = 255;
    }
  }

  return { size, albedo, roughness, height };
}

// ============================================================================
// 4. Beton (Concrete) — formwork lift seams, tie holes, aggregate & pitting
// ============================================================================

function generateConcreteBuffers(size: number): RawPbrBuffers {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const panelsY = 4;
  const panelsX = 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * panelsY;
    const row = Math.floor(rowF);
    const rv = rowF - row;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const colF = u * panelsX;
      const col = Math.floor(colF);
      const cu = colF - col;

      const blotch = fbmPeriodic(u, v, 6, 4, 151);
      const aggregate = valueNoisePeriodic(u, v, 32, 32, 163);
      const micropore = valueNoisePeriodic(u, v, 64, 64, 179);

      // Formwork horizontal & vertical seams
      const seamH = smoothstep(0.0, 0.025, rv) * smoothstep(1.0, 0.975, rv);
      const seamV = smoothstep(0.0, 0.015, cu) * smoothstep(1.0, 0.985, cu);
      const seamMask = seamH * seamV;

      // Formwork tie-rod pockets centered inside each panel
      const dTie = Math.hypot(cu - 0.5, rv - 0.5);
      const tieDimple = smoothstep(0.075, 0.032, dTie);

      // Fine surface air pits
      const airPit = smoothstep(0.84, 0.94, micropore) * 0.25;

      const hVal =
        (0.55 + (blotch - 0.5) * 0.12 + (aggregate - 0.5) * 0.16 - airPit) *
          lerp(0.65, 1.0, seamMask) -
        tieDimple * 0.28;
      const pIdx = y * size + x;
      height[pIdx] = clamp01(hVal);

      const val = clamp01(
        lerp(0.64, 0.82, blotch) *
          lerp(0.92, 1.07, aggregate) *
          lerp(0.68, 1.0, seamMask) *
          lerp(1.0, 0.58, tieDimple) -
          airPit * 0.12
      );

      const roughVal = clamp01(0.76 + (1 - blotch) * 0.14 + (1 - seamMask) * 0.08 + airPit * 0.12);

      const i = pIdx * 4;
      albedo[i] = Math.round(val * 0.99 * 255);
      albedo[i + 1] = Math.round(val * 1.0 * 255);
      albedo[i + 2] = Math.round(val * 1.01 * 255);
      albedo[i + 3] = 255;

      const rByte = Math.round(roughVal * 255);
      roughness[i] = rByte;
      roughness[i + 1] = rByte;
      roughness[i + 2] = rByte;
      roughness[i + 3] = 255;
    }
  }

  return { size, albedo, roughness, height };
}

// ============================================================================
// 5. Ho'l Tuproq (Wet Soil) — alluvial mud, moisture puddles & organic pebbles
// ============================================================================

function generateWetSoilBuffers(size: number): RawPbrBuffers {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const macroMound = fbmPeriodic(u, v, 4, 4, 211);
      const mudClump = fbmPeriodic(u, v, 12, 3, 227);
      const pebbles = valueNoisePeriodic(u, v, 36, 36, 239);
      const pebbleBump = smoothstep(0.68, 0.88, pebbles) * 0.22;

      // Low-lying depressions collect glossy moisture puddles
      const moisturePool = smoothstep(0.54, 0.28, macroMound * 0.75 + mudClump * 0.25);

      const rawHeight = macroMound * 0.56 + mudClump * 0.28 + pebbleBump;
      // Puddles flatten local micro-normal smoothly
      const hVal = lerp(rawHeight, 0.28, moisturePool * 0.82);

      const pIdx = y * size + x;
      height[pIdx] = hVal;

      // Damp soil is rich dark umber; puddles deepen darkness further while staying glossy
      const dryShade = lerp(0.56, 0.96, mudClump) * lerp(0.88, 1.12, macroMound);
      const wetDarken = lerp(1.0, 0.46, moisturePool);
      const rCol = clamp01(0.46 * dryShade * wetDarken + pebbleBump * 0.14);
      const gCol = clamp01(0.37 * dryShade * wetDarken + pebbleBump * 0.12);
      const bCol = clamp01(0.27 * dryShade * wetDarken + pebbleBump * 0.09);

      // Matte soil ridges (0.86) vs specular wet mud/puddles (0.14 - 0.30)
      const roughVal = lerp(clamp01(0.76 + (1 - mudClump) * 0.16), 0.16, moisturePool);

      const i = pIdx * 4;
      albedo[i] = Math.round(rCol * 255);
      albedo[i + 1] = Math.round(gCol * 255);
      albedo[i + 2] = Math.round(bCol * 255);
      albedo[i + 3] = 255;

      const rByte = Math.round(roughVal * 255);
      roughness[i] = rByte;
      roughness[i + 1] = rByte;
      roughness[i + 2] = rByte;
      roughness[i + 3] = 255;
    }
  }

  return { size, albedo, roughness, height };
}

// ============================================================================
// Suite Builder + Material Maker Override Loader (Zero-404 Manifest Pattern)
// ============================================================================

function loadImageTexture(
  url: string,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeatX: number,
  repeatY: number
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = colorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = Math.max(1, anisotropy);
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

function resolveOverrideUrls(
  kind: PbrMaterialKind,
  entry: boolean | TextureManifestOverrideEntry | undefined
): TextureManifestOverrideEntry | null {
  if (!entry) return null;
  if (entry === true) {
    return {
      albedo: `/textures/${kind}/albedo.png`,
      normal: `/textures/${kind}/normal.png`,
      roughness: `/textures/${kind}/roughness.png`,
    };
  }
  const normalize = (p: string | undefined) => {
    if (!p) return undefined;
    if (p.startsWith('/') || p.startsWith('http://') || p.startsWith('https://')) {
      return p;
    }
    return `/textures/${p.replace(/^\.?\//, '')}`;
  };
  return {
    albedo: normalize(entry.albedo),
    normal: normalize(entry.normal),
    roughness: normalize(entry.roughness),
  };
}

export function createPbrMaterialSuite(options?: {
  resolution?: number;
  anisotropy?: number;
}): PbrMaterialSuite {
  const res = options?.resolution ?? 256;
  let currentAniso = Math.max(1, options?.anisotropy ?? 4);
  let disposed = false;

  const triplets: Record<PbrMaterialKind, PbrTextureTriplet> = {
    roof_tile: createTripletFromBuffers('roof_tile', generateRoofTileBuffers(res), 2.4, currentAniso, 2, 2),
    wood: createTripletFromBuffers('wood', generateWoodBuffers(res), 2.2, currentAniso, 2, 2),
    stone: createTripletFromBuffers('stone', generateStoneBuffers(res), 3.0, currentAniso, 2, 2),
    concrete: createTripletFromBuffers('concrete', generateConcreteBuffers(res), 1.8, currentAniso, 2, 2),
    wet_soil: createTripletFromBuffers('wet_soil', generateWetSoilBuffers(res), 2.6, currentAniso, 4, 4),
  };

  const bindings: MaterialBinding[] = [];
  const allCreatedTextures = new Set<THREE.Texture>();
  for (const k of PBR_MATERIAL_KINDS) {
    allCreatedTextures.add(triplets[k].map);
    allCreatedTextures.add(triplets[k].normalMap);
    allCreatedTextures.add(triplets[k].roughnessMap);
  }

  function applyTripletToBinding(b: MaterialBinding): void {
    const t = triplets[b.kind];
    if (b.channels.albedo) b.material.map = t.map;
    if (b.channels.normal) b.material.normalMap = t.normalMap;
    if (b.channels.roughness) b.material.roughnessMap = t.roughnessMap;
    b.material.needsUpdate = true;
    b.onSwap?.(t);
  }

  function bindMaterial(
    kind: PbrMaterialKind,
    material: THREE.MeshStandardMaterial,
    bindOpts?: {
      albedo?: boolean;
      normal?: boolean;
      roughness?: boolean;
      normalScale?: number;
      onSwap?: (triplet: PbrTextureTriplet) => void;
    }
  ): THREE.MeshStandardMaterial {
    const channels = {
      albedo: bindOpts?.albedo ?? true,
      normal: bindOpts?.normal ?? true,
      roughness: bindOpts?.roughness ?? true,
    };
    const binding: MaterialBinding = {
      kind,
      material,
      channels,
      onSwap: bindOpts?.onSwap,
    };
    if (channels.normal && bindOpts?.normalScale !== undefined) {
      material.normalScale.set(bindOpts.normalScale, bindOpts.normalScale);
    }
    bindings.push(binding);
    applyTripletToBinding(binding);
    return material;
  }

  function setAnisotropy(anisotropy: number): void {
    currentAniso = Math.max(1, anisotropy);
    for (const tex of allCreatedTextures) {
      tex.anisotropy = currentAniso;
      tex.needsUpdate = true;
    }
  }

  async function applyManifestOverrides(
    manifestUrl = '/textures/manifest.json'
  ): Promise<PbrMaterialKind[]> {
    if (disposed || typeof fetch === 'undefined') return [];
    let manifest: TextureOverrideManifest | null = null;
    try {
      const resp = await fetch(manifestUrl, { cache: 'no-cache' });
      if (!resp.ok) return [];
      manifest = (await resp.json()) as TextureOverrideManifest;
    } catch {
      return [];
    }

    if (!manifest?.overrides || disposed) return [];
    const updatedKinds: PbrMaterialKind[] = [];

    for (const kind of PBR_MATERIAL_KINDS) {
      const urls = resolveOverrideUrls(kind, manifest.overrides[kind]);
      if (!urls) continue;

      const cur = triplets[kind];
      try {
        const [nextMap, nextNormal, nextRough] = await Promise.all([
          urls.albedo
            ? loadImageTexture(
                urls.albedo,
                THREE.SRGBColorSpace,
                currentAniso,
                cur.repeatX,
                cur.repeatY
              )
            : Promise.resolve(null),
          urls.normal
            ? loadImageTexture(
                urls.normal,
                THREE.NoColorSpace,
                currentAniso,
                cur.repeatX,
                cur.repeatY
              )
            : Promise.resolve(null),
          urls.roughness
            ? loadImageTexture(
                urls.roughness,
                THREE.NoColorSpace,
                currentAniso,
                cur.repeatX,
                cur.repeatY
              )
            : Promise.resolve(null),
        ]);

        if (disposed) {
          nextMap?.dispose();
          nextNormal?.dispose();
          nextRough?.dispose();
          return updatedKinds;
        }

        if (nextMap) {
          allCreatedTextures.add(nextMap);
          cur.map = nextMap;
        }
        if (nextNormal) {
          allCreatedTextures.add(nextNormal);
          cur.normalMap = nextNormal;
        }
        if (nextRough) {
          allCreatedTextures.add(nextRough);
          cur.roughnessMap = nextRough;
        }
        if (nextMap || nextNormal || nextRough) {
          cur.source = 'material_maker';
          updatedKinds.push(kind);
          for (const b of bindings) {
            if (b.kind === kind) {
              applyTripletToBinding(b);
            }
          }
        }
      } catch (err) {
        console.warn(`Skipped Material Maker override for "${kind}":`, err);
      }
    }

    return updatedKinds;
  }

  function dispose(): void {
    disposed = true;
    bindings.length = 0;
    for (const tex of allCreatedTextures) {
      tex.dispose();
    }
    allCreatedTextures.clear();
  }

  return {
    triplets,
    bindMaterial,
    setAnisotropy,
    applyManifestOverrides,
    dispose,
  };
}
