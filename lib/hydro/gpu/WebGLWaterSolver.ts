/**
 * WebGL2 Ping-Pong GPU Finite-Volume Shallow Water Equations Solver
 */

import * as THREE from 'three';
import { WaterFieldState } from '../physics/WaterState';
import {
  createGPUStateBuffers,
  PingPongRenderTargets,
  syncCPUStateToGPUBuffers,
} from './GPUStateBuffers';

const ORTHO_QUAD_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COPY_FRAG = `
  precision highp float;
  uniform sampler2D uSource;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(uSource, vUv);
  }
`;

const SWE_STEP_FRAG = `
  precision highp float;
  uniform sampler2D uState;
  uniform sampler2D uBed;
  uniform vec2 uTexel;
  uniform float uDt;
  uniform float uDx;
  uniform float uDz;
  uniform float uG;
  uniform float uEpsDry;
  uniform float uManningMult;
  uniform vec2 uWindForce;
  uniform float uRainEvapDh;
  varying vec2 vUv;

  vec3 hllFlux(float hL, float unL, float utL, float hR, float unR, float utR) {
    if (hL <= uEpsDry && hR <= uEpsDry) return vec3(0.0);
    float cL = sqrt(uG * max(0.0, hL));
    float cR = sqrt(uG * max(0.0, hR));

    float sL;
    float sR;
    if (hL <= uEpsDry) {
      sL = unR - 2.0 * cR;
      sR = unR + cR;
    } else if (hR <= uEpsDry) {
      sL = unL - cL;
      sR = unL + 2.0 * cL;
    } else {
      float uStar = 0.5 * (unL + unR) + cL - cR;
      float cStar = 0.5 * (cL + cR) + 0.25 * (unL - unR);
      sL = min(unL - cL, uStar - cStar);
      sR = max(unR + cR, uStar + cStar);
    }

    vec3 fL = vec3(hL * unL, hL * unL * unL + 0.5 * uG * hL * hL, hL * unL * utL);
    vec3 fR = vec3(hR * unR, hR * unR * unR + 0.5 * uG * hR * hR, hR * unR * utR);

    if (sL >= 0.0) return fL;
    if (sR <= 0.0) return fR;

    float denom = max(1e-6, sR - sL);
    vec3 uDiff = vec3(hR - hL, hR * unR - hL * unL, hR * utR - hL * utL);
    return (sR * fL - sL * fR + sL * sR * uDiff) / denom;
  }

  void sampleNeighbor(
    vec2 uvOffset,
    bool outOfWall,
    bool isXDir,
    bool freeOutflowSouth,
    float hC,
    float uC,
    float vC,
    float zbC,
    out float hN,
    out float uN,
    out float vN,
    out float zbN
  ) {
    if (freeOutflowSouth) {
      hN = hC;
      uN = uC;
      vN = max(0.0, vC);
      zbN = zbC;
      return;
    }
    vec2 nuv = clamp(vUv + uvOffset, vec2(0.5) * uTexel, vec2(1.0) - vec2(0.5) * uTexel);
    vec4 nSt = texture2D(uState, nuv);
    vec4 nBd = texture2D(uBed, nuv);
    if (outOfWall || nBd.z > 0.5) {
      hN = hC;
      zbN = zbC;
      uN = isXDir ? -uC : uC;
      vN = isXDir ? vC : -vC;
    } else {
      hN = max(0.0, nSt.x);
      zbN = nBd.x;
      float hReg = max(hN, 1e-4);
      uN = hN > uEpsDry ? nSt.y / hReg : 0.0;
      vN = hN > uEpsDry ? nSt.z / hReg : 0.0;
    }
  }

  void main() {
    vec4 st = texture2D(uState, vUv);
    vec4 bd = texture2D(uBed, vUv);
    if (bd.z > 0.5) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float hC = max(0.0, st.x);
    float huC = st.y;
    float hvC = st.z;
    float foamC = st.w;
    float zbC = bd.x;
    float manningN = bd.y * uManningMult;
    float hRegC = max(hC, 1e-4);
    float uC = hC > uEpsDry ? huC / hRegC : 0.0;
    float vC = hC > uEpsDry ? hvC / hRegC : 0.0;
    float etaC = zbC + hC;

    bool atWest = vUv.x < uTexel.x;
    bool atEast = vUv.x > 1.0 - uTexel.x;
    bool atNorth = vUv.y < uTexel.y;
    bool atSouth = vUv.y > 1.0 - uTexel.y;

    float hL, uL, vL, zbL;
    sampleNeighbor(vec2(-uTexel.x, 0.0), atWest, true, false, hC, uC, vC, zbC, hL, uL, vL, zbL);
    float hR, uR, vR, zbR;
    sampleNeighbor(vec2(uTexel.x, 0.0), atEast, true, false, hC, uC, vC, zbC, hR, uR, vR, zbR);
    float hD, uD, vD, zbD;
    sampleNeighbor(vec2(0.0, -uTexel.y), atNorth, false, false, hC, uC, vC, zbC, hD, uD, vD, zbD);
    float hU, uU, vU, zbU;
    sampleNeighbor(vec2(0.0, uTexel.y), false, false, atSouth, hC, uC, vC, zbC, hU, uU, vU, zbU);

    float zStarR = max(zbC, zbR);
    float hCR = max(0.0, etaC - zStarR);
    vec3 fluxR = hllFlux(hCR, uC, vC, max(0.0, zbR + hR - zStarR), uR, vR);
    float pCorrR = 0.5 * uG * (hC * hC - hCR * hCR);

    float zStarL = max(zbL, zbC);
    float hCL = max(0.0, etaC - zStarL);
    vec3 fluxL = hllFlux(max(0.0, zbL + hL - zStarL), uL, vL, hCL, uC, vC);
    float pCorrL = 0.5 * uG * (hC * hC - hCL * hCL);

    float zStarU = max(zbC, zbU);
    float hCU = max(0.0, etaC - zStarU);
    vec3 fluxU = hllFlux(hCU, vC, uC, max(0.0, zbU + hU - zStarU), vU, uU);
    float pCorrU = 0.5 * uG * (hC * hC - hCU * hCU);

    float zStarD = max(zbD, zbC);
    float hCD = max(0.0, etaC - zStarD);
    vec3 fluxD = hllFlux(max(0.0, zbD + hD - zStarD), vD, uD, hCD, vC, uC);
    float pCorrD = 0.5 * uG * (hC * hC - hCD * hCD);

    float invDx = 1.0 / uDx;
    float invDz = 1.0 / uDz;

    float dh = (fluxR.x - fluxL.x) * invDx + (fluxU.x - fluxD.x) * invDz;
    float dhu = ((fluxR.y + pCorrR) - (fluxL.y + pCorrL)) * invDx + (fluxU.z - fluxD.z) * invDz;
    float dhv = (fluxR.z - fluxL.z) * invDx + ((fluxU.y + pCorrU) - (fluxD.y + pCorrD)) * invDz;

    float nextH = max(0.0, hC - uDt * dh + uRainEvapDh);
    if (nextH <= 0.0) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float windW = min(1.0, nextH / 0.25);
    float qx = huC - uDt * dhu + uWindForce.x * windW * uDt;
    float qz = hvC - uDt * dhv + uWindForce.y * windW * uDt;

    float qMag = length(vec2(qx, qz));
    if (qMag > 1e-8) {
      float hEff = max(nextH, 5e-3);
      float denom = 1.0 + (uDt * uG * manningN * manningN * qMag) / pow(hEff, 2.3333333);
      qx /= denom;
      qz /= denom;
    }

    if (nextH <= uEpsDry) {
      qx = 0.0;
      qz = 0.0;
    }

    float spd = length(vec2(qx, qz)) / max(nextH, 1e-3);
    float froude = spd / sqrt(uG * max(nextH, 1e-3));
    float nextFoam = clamp(foamC * exp(-0.35 * uDt) + max(0.0, froude - 0.65) * 0.4 * uDt, 0.0, 1.0);

    gl_FragColor = vec4(nextH, qx, qz, nextFoam);
  }
`;

export class WebGLWaterSolver {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly buffers: PingPongRenderTargets;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly quad: THREE.Mesh;
  private readonly copyMat: THREE.ShaderMaterial;
  private readonly stepMat: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, nx: number, nz: number) {
    this.renderer = renderer;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const hasFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));
    this.buffers = createGPUStateBuffers(nx, nz, !hasFloat);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: ORTHO_QUAD_VERT,
      fragmentShader: COPY_FRAG,
      uniforms: {
        uSource: { value: this.buffers.stateUploadTexture },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.stepMat = new THREE.ShaderMaterial({
      vertexShader: ORTHO_QUAD_VERT,
      fragmentShader: SWE_STEP_FRAG,
      uniforms: {
        uState: { value: this.buffers.read.texture },
        uBed: { value: this.buffers.bedTexture },
        uTexel: { value: new THREE.Vector2(1 / nx, 1 / nz) },
        uDt: { value: 0.02 },
        uDx: { value: 4.0 },
        uDz: { value: 5.0 },
        uG: { value: 9.81 },
        uEpsDry: { value: 1e-4 },
        uManningMult: { value: 1.0 },
        uWindForce: { value: new THREE.Vector2(0, 0) },
        uRainEvapDh: { value: 0.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat);
    this.scene.add(this.quad);
  }

  getHeightFieldTexture(): THREE.Texture {
    return this.buffers.read.texture;
  }

  getBedTexture(): THREE.Texture {
    return this.buffers.bedTexture;
  }

  uploadFromCPUState(state: WaterFieldState): void {
    syncCPUStateToGPUBuffers(state, this.buffers);
    const prevTarget = this.renderer.getRenderTarget();
    this.quad.material = this.copyMat;
    this.copyMat.uniforms.uSource.value = this.buffers.stateUploadTexture;
    this.renderer.setRenderTarget(this.buffers.read);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(prevTarget);
  }

  stepGPU(params: {
    dt: number;
    dx: number;
    dz: number;
    gravityMps2: number;
    epsDry: number;
    manningMult: number;
    windForceX: number;
    windForceZ: number;
    rainEvapDh?: number;
  }): void {
    const prevTarget = this.renderer.getRenderTarget();
    this.quad.material = this.stepMat;
    this.stepMat.uniforms.uState.value = this.buffers.read.texture;
    this.stepMat.uniforms.uDt.value = params.dt;
    this.stepMat.uniforms.uDx.value = params.dx;
    this.stepMat.uniforms.uDz.value = params.dz;
    this.stepMat.uniforms.uG.value = params.gravityMps2;
    this.stepMat.uniforms.uEpsDry.value = params.epsDry;
    this.stepMat.uniforms.uManningMult.value = params.manningMult;
    this.stepMat.uniforms.uWindForce.value.set(params.windForceX, params.windForceZ);
    this.stepMat.uniforms.uRainEvapDh.value = params.rainEvapDh ?? 0.0;

    this.renderer.setRenderTarget(this.buffers.write);
    this.renderer.render(this.scene, this.camera);
    this.buffers.swap();
    this.renderer.setRenderTarget(prevTarget);
  }

  readBackToCPUState(state: WaterFieldState): void {
    this.renderer.readRenderTargetPixels(
      this.buffers.read,
      0,
      0,
      this.buffers.nx,
      this.buffers.nz,
      this.buffers.readBuffer
    );
    const buf = this.buffers.readBuffer;
    for (let i = 0; i < state.cellCount; i++) {
      if (state.solidMask[i]) continue;
      const o = i * 4;
      state.h[i] = Math.max(0, buf[o]);
      state.hu[i] = buf[o + 1];
      state.hv[i] = buf[o + 2];
      state.foam[i] = Math.max(0, Math.min(1, buf[o + 3]));
    }
  }

  dispose(): void {
    this.quad.geometry.dispose();
    this.copyMat.dispose();
    this.stepMat.dispose();
    this.buffers.dispose();
  }
}
