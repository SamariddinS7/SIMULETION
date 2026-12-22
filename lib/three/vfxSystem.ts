/**
 * Effekseer-inspired soft-particle VFX engine.
 * Zero-allocation ring-buffer particle pool supporting explosions (fireball, rising smoke,
 * high-velocity sparks, expanding shockwave ring, transient flash light) and water splashes.
 */
import * as THREE from 'three';
import { createSoftParticleTexture } from './proceduralMaterials';

export interface VfxStats {
  activeParticles: number;
  activeShockwaves: number;
  explosionsTriggered: number;
}

export interface VfxSystem {
  group: THREE.Group;
  spawnExplosion: (x: number, y: number, z: number, scale?: number) => void;
  spawnWaterSplash: (x: number, y: number, z: number, scale?: number) => void;
  update: (dt: number) => void;
  getStats: () => VfxStats;
  dispose: () => void;
}

interface ParticlePool {
  max: number;
  cursor: number;
  active: Uint8Array;
  pos: Float32Array;
  vel: Float32Array;
  age: Float32Array;
  life: Float32Array;
  gravity: number;
  drag: number;
  geo: THREE.BufferGeometry;
  attr: THREE.BufferAttribute;
  mat: THREE.PointsMaterial;
  points: THREE.Points;
}

interface ShockwaveSlot {
  active: boolean;
  age: number;
  life: number;
  maxScale: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export function createVfxSystem(isSoftwareGl = false): VfxSystem {
  const group = new THREE.Group();
  group.name = 'EffekseerVfxSystem';

  const smokeTex = createSoftParticleTexture('smoke', 128);
  const fireTex = createSoftParticleTexture('fire', 128);
  const sparkTex = createSoftParticleTexture('spark', 64);
  const ringTex = createSoftParticleTexture('ring', 128);

  const makePool = (
    max: number,
    tex: THREE.CanvasTexture,
    colorHex: number,
    size: number,
    opacity: number,
    additive: boolean,
    gravity: number,
    drag: number
  ): ParticlePool => {
    const pos = new Float32Array(max * 3);
    pos.fill(-9999);
    const vel = new Float32Array(max * 3);
    const age = new Float32Array(max);
    const life = new Float32Array(max);
    const active = new Uint8Array(max);

    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(pos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);

    const mat = new THREE.PointsMaterial({
      map: tex,
      color: colorHex,
      size,
      sizeAttenuation: true,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 14;
    group.add(points);

    return { max, cursor: 0, active, pos, vel, age, life, gravity, drag, geo, attr, mat, points };
  };

  const smokePool = makePool(
    isSoftwareGl ? 140 : 320,
    smokeTex,
    0xc8ccd0,
    13.5,
    0.46,
    false,
    -1.8, // Buoyant upward curl
    0.96
  );
  const firePool = makePool(
    isSoftwareGl ? 110 : 240,
    fireTex,
    0xffaa44,
    11.5,
    0.85,
    true,
    -2.5,
    0.92
  );
  const sparkPool = makePool(
    isSoftwareGl ? 120 : 260,
    sparkTex,
    0xffe08a,
    3.6,
    0.95,
    true,
    14.5, // Heavy downward arc
    0.985
  );
  const splashPool = makePool(
    isSoftwareGl ? 120 : 260,
    smokeTex,
    0xdff6ff,
    6.8,
    0.58,
    false,
    11.2,
    0.97
  );

  // Shockwave rings
  const ringGeo = new THREE.PlaneGeometry(2, 2);
  ringGeo.rotateX(-Math.PI / 2);
  const shockwaves: ShockwaveSlot[] = [];
  for (let i = 0; i < 6; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      map: ringTex,
      color: 0xffe4ad,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const rMesh = new THREE.Mesh(ringGeo, rMat);
    rMesh.visible = false;
    rMesh.renderOrder = 15;
    group.add(rMesh);
    shockwaves.push({ active: false, age: 0, life: 1.0, maxScale: 30, mesh: rMesh, mat: rMat });
  }

  // Transient explosion point light flash
  const flashLight = isSoftwareGl ? null : new THREE.PointLight(0xffb85c, 0, 140, 1.5);
  if (flashLight) {
    group.add(flashLight);
  }
  let flashTimer = 0;
  let flashMax = 0.45;

  let explosionsTriggered = 0;
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const emitParticle = (
    pool: ParticlePool,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lifeS: number
  ) => {
    const i = pool.cursor % pool.max;
    pool.cursor = (pool.cursor + 1) % pool.max;
    pool.active[i] = 1;
    pool.pos[i * 3] = x;
    pool.pos[i * 3 + 1] = y;
    pool.pos[i * 3 + 2] = z;
    pool.vel[i * 3] = vx;
    pool.vel[i * 3 + 1] = vy;
    pool.vel[i * 3 + 2] = vz;
    pool.age[i] = 0;
    pool.life[i] = lifeS;
  };

  const spawnExplosion = (x: number, y: number, z: number, scale = 1.0) => {
    explosionsTriggered++;

    // Core fireballs
    const fireN = isSoftwareGl ? 18 : 34;
    for (let i = 0; i < fireN; i++) {
      const a = rand() * Math.PI * 2;
      const spd = (4 + rand() * 14) * scale;
      emitParticle(
        firePool,
        x + (rand() - 0.5) * 3.0 * scale,
        y + 0.8 + rand() * 2.2 * scale,
        z + (rand() - 0.5) * 3.0 * scale,
        Math.cos(a) * spd,
        (6 + rand() * 16) * scale,
        Math.sin(a) * spd,
        0.55 + rand() * 0.55
      );
    }

    // Rising billowing smoke plume
    const smokeN = isSoftwareGl ? 22 : 42;
    for (let i = 0; i < smokeN; i++) {
      const a = rand() * Math.PI * 2;
      const spd = (2.5 + rand() * 9.5) * scale;
      emitParticle(
        smokePool,
        x + (rand() - 0.5) * 4.5 * scale,
        y + 1.2 + rand() * 3.2 * scale,
        z + (rand() - 0.5) * 4.5 * scale,
        Math.cos(a) * spd,
        (5 + rand() * 13) * scale,
        Math.sin(a) * spd,
        2.2 + rand() * 2.0
      );
    }

    // High-velocity sparks
    const sparkN = isSoftwareGl ? 24 : 52;
    for (let i = 0; i < sparkN; i++) {
      const a = rand() * Math.PI * 2;
      const spd = (14 + rand() * 28) * scale;
      emitParticle(
        sparkPool,
        x,
        y + 1.2,
        z,
        Math.cos(a) * spd,
        (10 + rand() * 22) * scale,
        Math.sin(a) * spd,
        0.8 + rand() * 0.9
      );
    }

    // Shockwave ring slot
    const slot = shockwaves.find((s) => !s.active) ?? shockwaves[0];
    slot.active = true;
    slot.age = 0;
    slot.life = 0.85;
    slot.maxScale = 32 * scale;
    slot.mesh.position.set(x, y + 0.6, z);
    slot.mesh.scale.set(1, 1, 1);
    slot.mesh.visible = true;
    slot.mat.opacity = 0.92;

    if (flashLight) {
      flashLight.position.set(x, y + 4.5, z);
      flashLight.intensity = 220 * scale;
      flashTimer = flashMax;
    }
  };

  const spawnWaterSplash = (x: number, y: number, z: number, scale = 1.0) => {
    const n = isSoftwareGl ? 14 : 26;
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const spd = (2.2 + rand() * 7.5) * scale;
      emitParticle(
        splashPool,
        x + (rand() - 0.5) * 1.6 * scale,
        y + 0.3,
        z + (rand() - 0.5) * 1.6 * scale,
        Math.cos(a) * spd,
        (5.5 + rand() * 11.5) * scale,
        Math.sin(a) * spd,
        0.95 + rand() * 0.75
      );
    }
  };

  const stepPool = (pool: ParticlePool, dt: number): number => {
    let alive = 0;
    const damp = Math.pow(pool.drag, dt * 60);
    let dirty = false;
    for (let i = 0; i < pool.max; i++) {
      if (!pool.active[i]) continue;
      pool.age[i] += dt;
      if (pool.age[i] >= pool.life[i]) {
        pool.active[i] = 0;
        pool.pos[i * 3 + 1] = -9999;
        dirty = true;
        continue;
      }
      const k = i * 3;
      pool.vel[k] *= damp;
      pool.vel[k + 1] = pool.vel[k + 1] * damp - pool.gravity * dt;
      pool.vel[k + 2] *= damp;
      pool.pos[k] += pool.vel[k] * dt;
      pool.pos[k + 1] += pool.vel[k + 1] * dt;
      pool.pos[k + 2] += pool.vel[k + 2] * dt;
      alive++;
      dirty = true;
    }
    if (dirty) pool.attr.needsUpdate = true;
    return alive;
  };

  const pools = [smokePool, firePool, sparkPool, splashPool];
  let cachedActiveParticles = 0;
  let cachedActiveShockwaves = 0;

  return {
    group,
    spawnExplosion,
    spawnWaterSplash,
    update: (dt: number) => {
      const cDt = Math.min(0.05, Math.max(0, dt));
      if (cDt <= 0) return;

      let total = 0;
      for (const p of pools) total += stepPool(p, cDt);
      cachedActiveParticles = total;

      let swActive = 0;
      for (const sw of shockwaves) {
        if (!sw.active) continue;
        sw.age += cDt;
        const t = sw.age / sw.life;
        if (t >= 1) {
          sw.active = false;
          sw.mesh.visible = false;
          continue;
        }
        const eased = 1 - Math.pow(1 - t, 3);
        const s = 1 + eased * sw.maxScale;
        sw.mesh.scale.set(s, 1, s);
        sw.mat.opacity = (1 - t) * 0.92;
        swActive++;
      }
      cachedActiveShockwaves = swActive;

      if (flashLight && flashTimer > 0) {
        flashTimer = Math.max(0, flashTimer - cDt);
        const norm = flashTimer / flashMax;
        flashLight.intensity = 220 * norm * norm;
      }
    },
    getStats: () => ({
      activeParticles: cachedActiveParticles,
      activeShockwaves: cachedActiveShockwaves,
      explosionsTriggered,
    }),
    dispose: () => {
      smokeTex.dispose();
      fireTex.dispose();
      sparkTex.dispose();
      ringTex.dispose();
      ringGeo.dispose();
      for (const p of pools) {
        p.geo.dispose();
        p.mat.dispose();
      }
      for (const sw of shockwaves) sw.mat.dispose();
    },
  };
}
