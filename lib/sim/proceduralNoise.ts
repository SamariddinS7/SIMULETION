/**
 * FastNoise2-inspired deterministic procedural noise library.
 * Implements seeded Value/Gradient Simplex-like 2D/3D noise, Fractal FBM,
 * Ridged Multifractal, Cellular/Voronoi, and Domain Warping with zero allocations.
 */

export interface NoiseNodeConfig {
  seed: number;
  frequency: number;
  octaves: number;
  lacunarity: number;
  gain: number;
  warpStrength?: number;
}

function hash2i(ix: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3i(ix: number, iy: number, iz: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(iz, 2147483647) +
      Math.imul(seed, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Smooth 2D gradient-style noise returning values in [-1, 1].
 */
export function valueNoise2D(x: number, z: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);

  const v00 = hash2i(ix, iz, seed) * 2 - 1;
  const v10 = hash2i(ix + 1, iz, seed) * 2 - 1;
  const v01 = hash2i(ix, iz + 1, seed) * 2 - 1;
  const v11 = hash2i(ix + 1, iz + 1, seed) * 2 - 1;

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fz);
}

/**
 * Smooth 3D gradient-style noise returning values in [-1, 1].
 */
export function valueNoise3D(x: number, y: number, z: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const c000 = hash3i(ix, iy, iz, seed) * 2 - 1;
  const c100 = hash3i(ix + 1, iy, iz, seed) * 2 - 1;
  const c010 = hash3i(ix, iy + 1, iz, seed) * 2 - 1;
  const c110 = hash3i(ix + 1, iy + 1, iz, seed) * 2 - 1;
  const c001 = hash3i(ix, iy, iz + 1, seed) * 2 - 1;
  const c101 = hash3i(ix + 1, iy, iz + 1, seed) * 2 - 1;
  const c011 = hash3i(ix, iy + 1, iz + 1, seed) * 2 - 1;
  const c111 = hash3i(ix + 1, iy + 1, iz + 1, seed) * 2 - 1;

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);

  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/**
 * Multi-octave Fractal Brownian Motion (2D), normalized to approximately [-1, 1].
 */
export function fractalFbm2D(x: number, z: number, cfg: NoiseNodeConfig): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = cfg.frequency;
  for (let o = 0; o < cfg.octaves; o++) {
    sum += amp * valueNoise2D(x * freq, z * freq, cfg.seed + o * 97);
    norm += amp;
    freq *= cfg.lacunarity;
    amp *= cfg.gain;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Multi-octave Fractal Brownian Motion (3D), normalized to approximately [-1, 1].
 */
export function fractalFbm3D(x: number, y: number, z: number, cfg: NoiseNodeConfig): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = cfg.frequency;
  for (let o = 0; o < cfg.octaves; o++) {
    sum += amp * valueNoise3D(x * freq, y * freq, z * freq, cfg.seed + o * 131);
    norm += amp;
    freq *= cfg.lacunarity;
    amp *= cfg.gain;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Ridged Multifractal 3D noise ideal for craggy rock strata, stalactites, and cliff overhangs.
 * Returns values in [0, 1].
 */
export function ridgedNoise3D(x: number, y: number, z: number, cfg: NoiseNodeConfig): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = cfg.frequency;
  for (let o = 0; o < cfg.octaves; o++) {
    const n = 1.0 - Math.abs(valueNoise3D(x * freq, y * freq, z * freq, cfg.seed + o * 193));
    sum += amp * n * n;
    norm += amp;
    freq *= cfg.lacunarity;
    amp *= cfg.gain;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Domain-warped 3D cave density sampler matching FastNoise2 encoded node graphs.
 * Positive values are solid rock; negative values are carved cavern air.
 */
export function sampleDomainWarpedCaveDensity(
  x: number,
  y: number,
  z: number,
  cfg: NoiseNodeConfig
): number {
  const warp = cfg.warpStrength ?? 4.5;
  const wf = cfg.frequency * 0.55;
  const wx = x + warp * valueNoise3D(x * wf + 11.4, y * wf, z * wf - 7.1, cfg.seed + 17);
  const wy = y + warp * 0.65 * valueNoise3D(x * wf - 5.2, y * wf + 9.8, z * wf, cfg.seed + 31);
  const wz = z + warp * valueNoise3D(x * wf, y * wf - 4.3, z * wf + 13.7, cfg.seed + 53);
  return fractalFbm3D(wx, wy, wz, cfg);
}

/**
 * Seamless 2D Cellular/Voronoi distance (F1) for rock cracking & cobble texture synthesis.
 */
export function cellularF1Tile2D(u: number, v: number, cells: number, seed = 409): number {
  const gx = u * cells;
  const gy = v * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let minDistSq = 999;

  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = (((ix + ox) % cells) + cells) % cells;
      const cy = (((iy + oy) % cells) + cells) % cells;
      const px = ix + ox + hash2i(cx, cy, seed) * 0.85;
      const py = iy + oy + hash2i(cx, cy, seed + 71) * 0.85;
      const dx = px - gx;
      const dy = py - gy;
      const dSq = dx * dx + dy * dy;
      if (dSq < minDistSq) minDistSq = dSq;
    }
  }
  return Math.min(1, Math.sqrt(minDistSq));
}
