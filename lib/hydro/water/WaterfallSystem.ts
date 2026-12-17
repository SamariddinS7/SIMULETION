/**
 * Gravity-Driven Spillway Waterfalls, Mist Spray, Entrained Bubbles, Tracers & Velocity Vectors
 */

import * as THREE from 'three';
import { HydraulicGateState } from '../physics/GateController';
import { SI_CONSTANTS } from '../physics/PhysicsConfig';
import { bilinearSampleField } from '../physics/WaterGrid';
import { WaterFieldState } from '../physics/WaterState';

export interface Local3DCfdRefinementHook {
  onSpillwayJetParticleImpact?: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
}

interface BallisticParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  kind: 'jet' | 'spray' | 'bubble' | 'tracer';
}

export class WaterfallAndTracerSystem {
  readonly group = new THREE.Group();
  private particles: BallisticParticle[] = [];
  private jetMesh: THREE.InstancedMesh;
  private bubbleMesh: THREE.InstancedMesh;
  private tracerMesh: THREE.InstancedMesh;
  private vectorArrowsGroup = new THREE.Group();
  private arrowHelperPool: THREE.ArrowHelper[] = [];
  private dummy = new THREE.Object3D();
  private readonly maxPerKind: number;
  private cfdHook?: Local3DCfdRefinementHook;

  constructor(maxParticlesPerKind = 360, cfdHook?: Local3DCfdRefinementHook) {
    this.maxPerKind = maxParticlesPerKind;
    this.cfdHook = cfdHook;
    this.group.name = 'HydroWaterfallAndTracers';

    const jetGeo = new THREE.SphereGeometry(0.45, 6, 6);
    const jetMat = new THREE.MeshBasicMaterial({
      color: 0xeaf6ff,
      transparent: true,
      opacity: 0.78,
    });
    this.jetMesh = new THREE.InstancedMesh(jetGeo, jetMat, maxParticlesPerKind);
    this.jetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const bubGeo = new THREE.SphereGeometry(0.24, 5, 5);
    const bubMat = new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.6,
    });
    this.bubbleMesh = new THREE.InstancedMesh(bubGeo, bubMat, maxParticlesPerKind);
    this.bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const trGeo = new THREE.SphereGeometry(0.28, 6, 6);
    const trMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    });
    this.tracerMesh = new THREE.InstancedMesh(trGeo, trMat, maxParticlesPerKind);
    this.tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.group.add(this.jetMesh, this.bubbleMesh, this.tracerMesh, this.vectorArrowsGroup);

    const total = maxParticlesPerKind * 3;
    for (let i = 0; i < total; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 2,
        kind: i < maxParticlesPerKind ? 'jet' : i < maxParticlesPerKind * 2 ? 'bubble' : 'tracer',
      });
    }
  }

  private spawnParticle(
    kind: BallisticParticle['kind'],
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number
  ): void {
    const start =
      kind === 'jet' || kind === 'spray'
        ? 0
        : kind === 'bubble'
        ? this.maxPerKind
        : this.maxPerKind * 2;
    const end = start + this.maxPerKind;
    for (let i = start; i < end; i++) {
      if (!this.particles[i].active) {
        const p = this.particles[i];
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.age = 0;
        p.maxAge = maxAge;
        p.kind = kind;
        return;
      }
    }
  }

  update(params: {
    dt: number;
    state: WaterFieldState;
    gates: HydraulicGateState[];
    tailwaterEtaM: number;
    showFlowParticles: boolean;
    showFoam: boolean;
    showBubbles: boolean;
    showVelocityVectors: boolean;
  }): void {
    const dt = Math.min(0.06, Math.max(0.0, params.dt));
    const g = SI_CONSTANTS.GRAVITY_MPS2;
    const { state, gates, tailwaterEtaM } = params;

    this.jetMesh.visible = params.showFlowParticles || params.showFoam;
    this.bubbleMesh.visible = params.showBubbles;
    this.tracerMesh.visible = params.showFlowParticles;
    this.vectorArrowsGroup.visible = params.showVelocityVectors;

    for (const gate of gates) {
      if (gate.dischargeM3s < 1.0) continue;
      const emitCount = Math.min(5, Math.ceil(gate.dischargeM3s / 35.0));
      for (let k = 0; k < emitCount; k++) {
        const jx = (Math.random() - 0.5) * gate.widthM * 0.78;
        const speed = Math.max(4.0, gate.exitVelocityMps);
        const startY =
          gate.kind === 'low_level_sluice' ? gate.sillElevationM + 1.5 : gate.sillElevationM;
        const startZ = gate.kind === 'low_level_sluice' ? 9.5 : 5.5;
        this.spawnParticle(
          'jet',
          gate.centerX + jx,
          startY + (Math.random() - 0.5) * 0.9,
          startZ,
          (Math.random() - 0.5) * 0.8,
          gate.kind === 'low_level_sluice' ? -speed * 0.16 : -speed * 0.35,
          speed * (0.85 + Math.random() * 0.25),
          2.2 + Math.random() * 0.8
        );
      }
    }

    if (params.showFlowParticles && Math.random() < 0.75) {
      const rx = (Math.random() - 0.5) * 90;
      const rz = -260 + Math.random() * 540;
      const depth = bilinearSampleField(state.spec, state.h, rx, rz);
      if (depth > 0.25) {
        const eta = bilinearSampleField(state.spec, state.eta, rx, rz);
        const ux = bilinearSampleField(state.spec, state.u, rx, rz);
        const vz = bilinearSampleField(state.spec, state.v, rx, rz);
        if (Math.hypot(ux, vz) > 0.2) {
          this.spawnParticle('tracer', rx, eta + 0.12, rz, ux, 0, vz, 3.2);
        }
      }
    }

    let jetIdx = 0;
    let bubIdx = 0;
    let trIdx = 0;

    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        continue;
      }

      if (p.kind === 'jet' || p.kind === 'spray') {
        p.vy -= g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        const localEta = bilinearSampleField(state.spec, state.eta, p.x, p.z);
        const hitY = Math.max(tailwaterEtaM, localEta);
        if (p.y <= hitY && p.vy < 0) {
          this.cfdHook?.onSpillwayJetParticleImpact?.(p.x, hitY, p.z, p.vx, p.vy, p.vz);
          if (params.showBubbles && Math.random() < 0.45) {
            this.spawnParticle(
              'bubble',
              p.x + (Math.random() - 0.5) * 1.4,
              hitY - 0.8 - Math.random() * 1.4,
              p.z + (Math.random() - 0.5) * 1.4,
              p.vx * 0.2,
              1.1 + Math.random() * 0.9,
              p.vz * 0.25,
              1.2
            );
          }
          p.y = hitY + 0.18;
          p.vy = -p.vy * 0.18;
          p.vx *= 0.45;
          p.vz *= 0.55;
        }

        if (jetIdx < this.maxPerKind) {
          const s = 0.7 + 0.9 * (p.age / p.maxAge);
          this.dummy.position.set(p.x, p.y, p.z);
          this.dummy.scale.set(s, s * 0.75, s * 1.3);
          this.dummy.updateMatrix();
          this.jetMesh.setMatrixAt(jetIdx++, this.dummy.matrix);
        }
      } else if (p.kind === 'bubble') {
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        const localEta = bilinearSampleField(state.spec, state.eta, p.x, p.z);
        if (p.y > localEta + 0.05) {
          p.active = false;
          continue;
        }
        if (bubIdx < this.maxPerKind) {
          const s = 0.8 * (1 - p.age / p.maxAge);
          this.dummy.position.set(p.x, p.y, p.z);
          this.dummy.scale.set(s, s, s);
          this.dummy.updateMatrix();
          this.bubbleMesh.setMatrixAt(bubIdx++, this.dummy.matrix);
        }
      } else {
        const ux = bilinearSampleField(state.spec, state.u, p.x, p.z);
        const vz = bilinearSampleField(state.spec, state.v, p.x, p.z);
        const depth = bilinearSampleField(state.spec, state.h, p.x, p.z);
        if (depth <= 0.08) {
          p.active = false;
          continue;
        }
        p.x += ux * dt;
        p.z += vz * dt;
        p.y = bilinearSampleField(state.spec, state.eta, p.x, p.z) + 0.14;

        if (trIdx < this.maxPerKind) {
          const s = Math.sin((p.age / p.maxAge) * Math.PI);
          this.dummy.position.set(p.x, p.y, p.z);
          this.dummy.scale.set(s, s * 0.5, s * 1.6);
          this.dummy.updateMatrix();
          this.tracerMesh.setMatrixAt(trIdx++, this.dummy.matrix);
        }
      }
    }

    this.jetMesh.count = jetIdx;
    this.bubbleMesh.count = bubIdx;
    this.tracerMesh.count = trIdx;
    this.jetMesh.instanceMatrix.needsUpdate = true;
    this.bubbleMesh.instanceMatrix.needsUpdate = true;
    this.tracerMesh.instanceMatrix.needsUpdate = true;

    if (params.showVelocityVectors) {
      this.refreshVelocityVectorArrows(state);
    }
  }

  private refreshVelocityVectorArrows(state: WaterFieldState): void {
    const stepI = Math.max(4, Math.floor(state.spec.nx / 14));
    const stepJ = Math.max(4, Math.floor(state.spec.nz / 20));
    const dir = new THREE.Vector3();
    const origin = new THREE.Vector3();
    let poolIdx = 0;

    for (let j = 2; j < state.spec.nz - 2; j += stepJ) {
      for (let i = 2; i < state.spec.nx - 2; i += stepI) {
        const idx = j * state.spec.nx + i;
        if (state.solidMask[idx] || state.h[idx] < 0.25) continue;
        const vx = state.u[idx];
        const vz = state.v[idx];
        const spd = Math.hypot(vx, vz);
        if (spd < 0.25) continue;

        const x = state.spec.minX + (i + 0.5) * state.spec.dx;
        const z = state.spec.minZ + (j + 0.5) * state.spec.dz;
        const y = state.eta[idx] + 0.45;
        origin.set(x, y, z);
        dir.set(vx / spd, 0, vz / spd);
        const arrowLen = Math.min(18, 2.5 + spd * 1.4);

        let arrow = this.arrowHelperPool[poolIdx];
        if (!arrow) {
          arrow = new THREE.ArrowHelper(dir, origin, arrowLen, 0xfbbf24, 1.8, 1.1);
          this.arrowHelperPool.push(arrow);
          this.vectorArrowsGroup.add(arrow);
        } else {
          arrow.visible = true;
          arrow.position.copy(origin);
          arrow.setDirection(dir);
          arrow.setLength(arrowLen, 1.8, 1.1);
        }
        poolIdx++;
      }
    }

    for (let k = poolIdx; k < this.arrowHelperPool.length; k++) {
      this.arrowHelperPool[k].visible = false;
    }
  }

  dispose(): void {
    this.jetMesh.geometry.dispose();
    (this.jetMesh.material as THREE.Material).dispose();
    this.bubbleMesh.geometry.dispose();
    (this.bubbleMesh.material as THREE.Material).dispose();
    this.tracerMesh.geometry.dispose();
    (this.tracerMesh.material as THREE.Material).dispose();
    for (const a of this.arrowHelperPool) {
      a.dispose();
    }
  }
}
