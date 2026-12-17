/**
 * GPU Ping-Pong State Buffers & Bed Data Textures
 */

import * as THREE from 'three';
import { WaterFieldState } from '../physics/WaterState';

export interface PingPongRenderTargets {
  nx: number;
  nz: number;
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  bedTexture: THREE.DataTexture;
  stateUploadTexture: THREE.DataTexture;
  bedData: Float32Array;
  stateData: Float32Array;
  readBuffer: Float32Array;
  swap: () => void;
  dispose: () => void;
}

export function createGPUStateBuffers(
  nx: number,
  nz: number,
  useHalfFloatFallback = false
): PingPongRenderTargets {
  const texType = useHalfFloatFallback ? THREE.HalfFloatType : THREE.FloatType;

  const opts: THREE.RenderTargetOptions = {
    type: texType,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  };

  let rtA = new THREE.WebGLRenderTarget(nx, nz, opts);
  let rtB = new THREE.WebGLRenderTarget(nx, nz, opts);

  const bedData = new Float32Array(nx * nz * 4);
  const bedTexture = new THREE.DataTexture(bedData, nx, nz, THREE.RGBAFormat, THREE.FloatType);
  bedTexture.minFilter = THREE.NearestFilter;
  bedTexture.magFilter = THREE.NearestFilter;
  bedTexture.needsUpdate = true;

  const stateData = new Float32Array(nx * nz * 4);
  const stateUploadTexture = new THREE.DataTexture(
    stateData,
    nx,
    nz,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  stateUploadTexture.minFilter = THREE.NearestFilter;
  stateUploadTexture.magFilter = THREE.NearestFilter;
  stateUploadTexture.needsUpdate = true;

  const readBuffer = new Float32Array(nx * nz * 4);

  const holder: PingPongRenderTargets = {
    nx,
    nz,
    read: rtA,
    write: rtB,
    bedTexture,
    stateUploadTexture,
    bedData,
    stateData,
    readBuffer,
    swap: () => {
      const tmp = rtA;
      rtA = rtB;
      rtB = tmp;
      holder.read = rtA;
      holder.write = rtB;
    },
    dispose: () => {
      rtA.dispose();
      rtB.dispose();
      bedTexture.dispose();
      stateUploadTexture.dispose();
    },
  };

  return holder;
}

export function syncCPUStateToGPUBuffers(
  state: WaterFieldState,
  gpu: PingPongRenderTargets
): void {
  const { cellCount, h, hu, hv, foam, zb, manningN, solidMask } = state;
  const sArr = gpu.stateData;
  const bArr = gpu.bedData;

  for (let i = 0; i < cellCount; i++) {
    const o = i * 4;
    sArr[o] = h[i];
    sArr[o + 1] = hu[i];
    sArr[o + 2] = hv[i];
    sArr[o + 3] = foam[i];

    bArr[o] = zb[i];
    bArr[o + 1] = manningN[i];
    bArr[o + 2] = solidMask[i];
    bArr[o + 3] = 0;
  }

  gpu.stateUploadTexture.needsUpdate = true;
  gpu.bedTexture.needsUpdate = true;
}
