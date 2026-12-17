/**
 * Dynamic 3D Water Surface Mesh Synchronized with 2D Shallow Water Solver
 */

import * as THREE from 'three';
import { HydraulicGateState } from '../physics/GateController';
import { HydroVisualizationFlags, QualityTier } from '../physics/PhysicsConfig';
import { bilinearSampleField } from '../physics/WaterGrid';
import { CrossSectionTransect, VirtualGauge } from '../physics/WaterMeasurements';
import { WaterFieldState } from '../physics/WaterState';
import { createSolverWaterMaterial, SolverWaterShaderUniforms } from './WaterMaterial';
import { evaluateSurfaceWaveDisplacement } from './WaterWaves';
import { WaterfallAndTracerSystem } from './WaterfallSystem';

export class SolverWaterSurface {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private geometry: THREE.PlaneGeometry;
  private material: THREE.ShaderMaterial;
  private uniforms: SolverWaterShaderUniforms;
  private waterfalls: WaterfallAndTracerSystem;
  private markersGroup = new THREE.Group();

  private aDepth!: THREE.BufferAttribute;
  private aSpeed!: THREE.BufferAttribute;
  private aFoam!: THREE.BufferAttribute;
  private aFroude!: THREE.BufferAttribute;

  private segsX = 0;
  private segsZ = 0;

  constructor(
    state: WaterFieldState,
    qualityTier: QualityTier,
    horizonColorHex = 0x82a9cf,
    fogDensity = 0.0016
  ) {
    this.group.name = 'SolverHydroWaterSurface';
    const { material, uniforms } = createSolverWaterMaterial(horizonColorHex, fogDensity);
    this.material = material;
    this.uniforms = uniforms;

    this.geometry = this.createGridGeometry(state, qualityTier);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;

    const maxParticles =
      qualityTier === 'LOW' ? 140 : qualityTier === 'MEDIUM' ? 280 : qualityTier === 'HIGH' ? 500 : 800;
    this.waterfalls = new WaterfallAndTracerSystem(maxParticles);

    this.group.add(this.mesh, this.waterfalls.group, this.markersGroup);
  }

  private createGridGeometry(state: WaterFieldState, tier: QualityTier): THREE.PlaneGeometry {
    this.segsX = tier === 'LOW' ? 64 : tier === 'MEDIUM' ? 96 : tier === 'HIGH' ? 128 : 160;
    this.segsZ = tier === 'LOW' ? 96 : tier === 'MEDIUM' ? 144 : tier === 'HIGH' ? 192 : 240;

    const geo = new THREE.PlaneGeometry(
      state.spec.widthM,
      state.spec.lengthM,
      this.segsX,
      this.segsZ
    );
    geo.rotateX(-Math.PI * 0.5);

    const count = geo.attributes.position.count;
    this.aDepth = new THREE.BufferAttribute(new Float32Array(count), 1);
    this.aSpeed = new THREE.BufferAttribute(new Float32Array(count), 1);
    this.aFoam = new THREE.BufferAttribute(new Float32Array(count), 1);
    this.aFroude = new THREE.BufferAttribute(new Float32Array(count), 1);

    geo.setAttribute('aDepth', this.aDepth);
    geo.setAttribute('aSpeed', this.aSpeed);
    geo.setAttribute('aFoam', this.aFoam);
    geo.setAttribute('aFroude', this.aFroude);

    return geo;
  }

  rebuildForGrid(state: WaterFieldState, tier: QualityTier): void {
    const oldGeo = this.geometry;
    this.geometry = this.createGridGeometry(state, tier);
    this.mesh.geometry = this.geometry;
    oldGeo.dispose();
  }

  syncGaugesAndTransects(
    gauges: VirtualGauge[],
    transects: CrossSectionTransect[],
    state: WaterFieldState
  ): void {
    while (this.markersGroup.children.length > 0) {
      const child = this.markersGroup.children[0] as THREE.Mesh | THREE.Line;
      child.geometry?.dispose();
      const mat = child.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
      this.markersGroup.remove(child);
    }

    for (const g of gauges) {
      const yBed = bilinearSampleField(state.spec, state.zb, g.x, g.z);
      const yEta = bilinearSampleField(state.spec, state.eta, g.x, g.z);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.45, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      );
      pole.position.set(g.x, Math.max(yBed, yEta) + 4.5, g.z);
      this.markersGroup.add(pole);
    }

    for (const xs of transects) {
      const y1 = Math.max(
        bilinearSampleField(state.spec, state.zb, xs.x1, xs.z1),
        bilinearSampleField(state.spec, state.eta, xs.x1, xs.z1)
      ) + 1.5;
      const y2 = Math.max(
        bilinearSampleField(state.spec, state.zb, xs.x2, xs.z2),
        bilinearSampleField(state.spec, state.eta, xs.x2, xs.z2)
      ) + 1.5;
      const pts = [new THREE.Vector3(xs.x1, y1, xs.z1), new THREE.Vector3(xs.x2, y2, xs.z2)];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x34d399 });
      this.markersGroup.add(new THREE.Line(lineGeo, lineMat));
    }
  }

  setGpuTextures(
    stateTex: THREE.Texture | null,
    bedTex: THREE.Texture | null,
    state?: WaterFieldState
  ): void {
    const active = Boolean(stateTex && bedTex);
    this.uniforms.uUseGpuTex.value = active ? 1.0 : 0.0;
    this.uniforms.uGpuStateTex.value = stateTex;
    this.uniforms.uGpuBedTex.value = bedTex;
    if (state) {
      this.uniforms.uDomainBounds.value.set(
        state.spec.minX,
        state.spec.maxX,
        state.spec.minZ,
        state.spec.maxZ
      );
      this.uniforms.uGpuGridSize.value.set(state.spec.nx, state.spec.nz);
    }
  }

  update(params: {
    elapsedS: number;
    dtS: number;
    state: WaterFieldState;
    gates: HydraulicGateState[];
    tailwaterEtaM: number;
    windSpeedMps: number;
    windDirectionDeg: number;
    turbidity: number;
    viz: HydroVisualizationFlags;
  }): void {
    const {
      elapsedS,
      dtS,
      state,
      gates,
      tailwaterEtaM,
      windSpeedMps,
      windDirectionDeg,
      turbidity,
      viz,
    } = params;

    this.mesh.visible = viz.showWaterSurface;
    this.uniforms.uTime.value = elapsedS;
    this.uniforms.uTurbidity.value = turbidity;
    this.uniforms.uWindSpeed.value = windSpeedMps;
    this.uniforms.uWindDirRad.value = (windDirectionDeg * Math.PI) / 180.0;
    this.uniforms.uEnableReflection.value = viz.enableReflection ? 1.0 : 0.0;
    this.uniforms.uEnableRefraction.value = viz.enableRefraction ? 1.0 : 0.0;
    this.uniforms.uShowFoam.value = viz.showFoam ? 1.0 : 0.0;
    this.uniforms.uHeatmapMode.value = viz.showDepthHeatmap
      ? 1.0
      : viz.showVelocityHeatmap
      ? 2.0
      : 0.0;

    if (this.uniforms.uUseGpuTex.value < 0.5) {
      const pos = this.geometry.attributes.position as THREE.BufferAttribute;
      const norm = this.geometry.attributes.normal as THREE.BufferAttribute;
      const depthArr = this.aDepth.array as Float32Array;
      const speedArr = this.aSpeed.array as Float32Array;
      const foamArr = this.aFoam.array as Float32Array;
      const frArr = this.aFroude.array as Float32Array;

      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k);
        const z = pos.getZ(k);
        const h = Math.max(0, bilinearSampleField(state.spec, state.h, x, z));
        const zb = bilinearSampleField(state.spec, state.zb, x, z);

        if (h <= 0.01) {
          pos.setY(k, zb - 0.15);
          depthArr[k] = 0;
          speedArr[k] = 0;
          foamArr[k] = 0;
          frArr[k] = 0;
          norm.setXYZ(k, 0, 1, 0);
          continue;
        }

        const ux = bilinearSampleField(state.spec, state.u, x, z);
        const vz = bilinearSampleField(state.spec, state.v, x, z);
        const fm = bilinearSampleField(state.spec, state.foam, x, z);
        const fr = bilinearSampleField(state.spec, state.froude, x, z);
        const wave = evaluateSurfaceWaveDisplacement(
          x,
          z,
          elapsedS,
          h,
          windSpeedMps,
          windDirectionDeg
        );

        pos.setY(k, zb + h + wave.dy);
        depthArr[k] = h;
        speedArr[k] = Math.hypot(ux, vz);
        foamArr[k] = fm;
        frArr[k] = fr;
        norm.setXYZ(k, wave.dnx, 1.0, wave.dnz);
      }

      pos.needsUpdate = true;
      norm.needsUpdate = true;
      this.aDepth.needsUpdate = true;
      this.aSpeed.needsUpdate = true;
      this.aFoam.needsUpdate = true;
      this.aFroude.needsUpdate = true;
    }

    this.waterfalls.update({
      dt: dtS,
      state,
      gates,
      tailwaterEtaM,
      showFlowParticles: viz.showFlowParticles,
      showFoam: viz.showFoam,
      showBubbles: viz.showBubbles,
      showVelocityVectors: viz.showVelocityVectors,
    });
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.waterfalls.dispose();
    this.syncGaugesAndTransects([], [], {
      spec: { nx: 1, nz: 1, minX: 0, maxX: 1, minZ: 0, maxZ: 1, widthM: 1, lengthM: 1, dx: 1, dz: 1, cellAreaM2: 1 },
      cellCount: 1,
      zb: new Float64Array(1),
      manningN: new Float64Array(1),
      solidMask: new Uint8Array(1),
      h: new Float64Array(1),
      hu: new Float64Array(1),
      hv: new Float64Array(1),
      eta: new Float64Array(1),
      u: new Float64Array(1),
      v: new Float64Array(1),
      froude: new Float64Array(1),
      foam: new Float64Array(1),
      maxDepth: new Float64Array(1),
    });
  }
}
