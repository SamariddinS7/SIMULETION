/**
 * WebGPU Hydrodynamic Compute Solver Backend (Ping-Pong GPU-Resident)
 */

import { WaterFieldState } from '../physics/WaterState';
import { buildTslSweComputeKernels, TslSweKernelSet } from './TSLComputeKernels';

export class WebGPUWaterSolver {
  private renderer: any = null;
  private kernels: TslSweKernelSet | null = null;
  private initialized = false;
  private disposed = false;
  private activeReadIsA = true;
  private readonly nx: number;
  private readonly nz: number;

  constructor(nx: number, nz: number) {
    this.nx = nx;
    this.nz = nz;
  }

  async init(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const navGpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (!navGpu?.requestAdapter) return false;

    try {
      const webgpuMod = await import('three/webgpu');
      const WebGPURenderer = webgpuMod.WebGPURenderer;
      if (!WebGPURenderer) return false;

      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      const renderer = new WebGPURenderer({ canvas, antialias: false });
      await renderer.init();

      const kernels = await buildTslSweComputeKernels(this.nx, this.nz);
      if (!kernels) {
        renderer.dispose?.();
        return false;
      }
      this.renderer = renderer;
      this.kernels = kernels;
      this.activeReadIsA = true;
      this.initialized = true;
      return true;
    } catch {
      this.initialized = false;
      return false;
    }
  }

  isReady(): boolean {
    return this.initialized && !this.disposed && this.renderer !== null && this.kernels !== null;
  }

  uploadFromCPUState(state: WaterFieldState): void {
    if (!this.isReady() || !this.kernels) return;
    const targetArr = this.activeReadIsA
      ? this.kernels.readDataArrays.dataA
      : this.kernels.readDataArrays.dataB;
    const { bedData } = this.kernels.readDataArrays;

    for (let i = 0; i < state.cellCount; i++) {
      const o = i * 4;
      targetArr[o] = state.h[i];
      targetArr[o + 1] = state.hu[i];
      targetArr[o + 2] = state.hv[i];
      targetArr[o + 3] = state.foam[i];

      bedData[o] = state.zb[i];
      bedData[o + 1] = state.manningN[i];
      bedData[o + 2] = state.solidMask[i];
      bedData[o + 3] = 0;
    }
    const readBuf = (this.activeReadIsA
      ? this.kernels.buffers.stateA
      : this.kernels.buffers.stateB) as { value?: { needsUpdate?: boolean } };
    const bSt = this.kernels.buffers.bedStatic as { value?: { needsUpdate?: boolean } };
    if (readBuf?.value) readBuf.value.needsUpdate = true;
    if (bSt?.value) bSt.value.needsUpdate = true;
  }

  async stepGPU(params: {
    dt: number;
    dx: number;
    dz: number;
    gravityMps2: number;
    epsDry: number;
    manningMult: number;
    windForceX: number;
    windForceZ: number;
  }): Promise<boolean> {
    if (!this.isReady() || !this.kernels || !this.renderer) return false;
    try {
      const u = this.kernels.uniforms;
      u.dt.value = params.dt;
      u.dx.value = params.dx;
      u.dz.value = params.dz;
      u.g.value = params.gravityMps2;
      u.epsDry.value = params.epsDry;
      u.manningMult.value = params.manningMult;
      u.windFx.value = params.windForceX;
      u.windFz.value = params.windForceZ;

      const computeNode = this.activeReadIsA
        ? this.kernels.computeStepAtoB
        : this.kernels.computeStepBtoA;
      await this.renderer.computeAsync(computeNode);
      this.activeReadIsA = !this.activeReadIsA;
      return true;
    } catch {
      return false;
    }
  }

  async readBackToCPUStateAsync(state: WaterFieldState): Promise<boolean> {
    if (!this.isReady() || !this.kernels || !this.renderer) return false;
    try {
      const activeBuf = this.activeReadIsA
        ? this.kernels.buffers.stateA
        : this.kernels.buffers.stateB;
      const outBuf = await this.renderer.getArrayBufferAsync(activeBuf);
      if (!outBuf || outBuf.byteLength !== this.kernels.readDataArrays.dataA.byteLength) {
        return false;
      }
      const view = new Float32Array(outBuf);
      for (let i = 0; i < state.cellCount; i++) {
        if (state.solidMask[i]) continue;
        const o = i * 4;
        state.h[i] = Math.max(0, view[o]);
        state.hu[i] = view[o + 1];
        state.hv[i] = view[o + 2];
        state.foam[i] = Math.max(0, Math.min(1, view[o + 3]));
      }
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.initialized = false;
    if (this.renderer?.dispose) {
      this.renderer.dispose();
    }
    this.renderer = null;
    this.kernels = null;
  }
}
