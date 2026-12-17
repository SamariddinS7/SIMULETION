// Deterministic seeded PRNG, 2D Simplex/Gradient Noise, FBM, Ridged Multifractal,
// and Domain Warping utilities for realistic alpine geomorphology.

export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Permutation table builder for smooth gradient noise (Simplex-style 2D)
export class SeededNoise2D {
  private perm: Uint8Array;
  private gradX: Float32Array;
  private gradY: Float32Array;

  constructor(seed: number) {
    const rng = createMulberry32(seed);
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }

    this.gradX = new Float32Array(256);
    this.gradY = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const angle = (i / 256) * Math.PI * 2 + rng() * 0.12;
      this.gradX[i] = Math.cos(angle);
      this.gradY[i] = Math.sin(angle);
    }
  }

  /** Smooth 2D Simplex-like gradient noise returning roughly [-1, 1] */
  public simplex(xin: number, yin: number): number {
    const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
    const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const X0 = i - t;
    const Y0 = j - t;
    const x0 = xin - X0;
    const y0 = yin - Y0;

    let i1: number;
    let j1: number;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    } else {
      i1 = 0;
      j1 = 1;
    }

    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1.0 + 2.0 * G2;
    const y2 = y0 - 1.0 + 2.0 * G2;

    const ii = i & 255;
    const jj = j & 255;

    let n0 = 0;
    let n1 = 0;
    let n2 = 0;

    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      t0 *= t0;
      const gi0 = this.perm[ii + this.perm[jj]];
      n0 = t0 * t0 * (this.gradX[gi0] * x0 + this.gradY[gi0] * y0);
    }

    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      t1 *= t1;
      const gi1 = this.perm[ii + i1 + this.perm[jj + j1]];
      n1 = t1 * t1 * (this.gradX[gi1] * x1 + this.gradY[gi1] * y1);
    }

    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      t2 *= t2;
      const gi2 = this.perm[ii + 1 + this.perm[jj + 1]];
      n2 = t2 * t2 * (this.gradX[gi2] * x2 + this.gradY[gi2] * y2);
    }

    // Scale to [-1, 1]
    return 70.0 * (n0 + n1 + n2);
  }

  /** Standard Fractal Brownian Motion in [0, 1] */
  public fbm(
    x: number,
    y: number,
    octaves = 5,
    lacunarity = 2.04,
    gain = 0.5
  ): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1.0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += (this.simplex(x * freq, y * freq) * 0.5 + 0.5) * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0.5;
  }

  /** Musgrave-style sharp alpine Ridged Multifractal in [0, 1] */
  public ridged(
    x: number,
    y: number,
    octaves = 6,
    lacunarity = 2.08,
    gain = 0.51,
    offset = 1.0
  ): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1.0;
    let weight = 1.0;
    let norm = 0;

    for (let o = 0; o < octaves; o++) {
      let n = this.simplex(x * freq, y * freq);
      n = offset - Math.abs(n);
      n = n * n * weight;
      weight = clamp01(n * 1.85);
      sum += n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? clamp01(sum / norm) : 0;
  }

  /** Domain-warped ridged multifractal for organic mountain spurs & couloirs */
  public warpedRidged(
    x: number,
    y: number,
    warpStrength = 0.45,
    octaves = 6
  ): number {
    const wx = this.simplex(x * 0.55 + 3.1, y * 0.55 - 1.7) * warpStrength;
    const wy = this.simplex(x * 0.55 - 5.4, y * 0.55 + 4.2) * warpStrength;
    return this.ridged(x + wx, y + wy, octaves);
  }
}
