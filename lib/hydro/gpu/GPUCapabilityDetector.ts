/**
 * Runtime Hardware & Compute Engine Capability Detector
 */

import {
  ActiveComputeEngine,
  ComputeEnginePreference,
  QUALITY_PRESETS,
  QualityTier,
} from '../physics/PhysicsConfig';

export interface ComputeCapabilities {
  hasWebGPU: boolean;
  webGpuAdapterName: string | null;
  hasWebGL2: boolean;
  hasFloatColorBuffer: boolean;
  hasHalfFloatColorBuffer: boolean;
  isSoftwareRenderer: boolean;
  rendererName: string | null;
  maxTextureSize: number;
  hasWebWorkers: boolean;
  hardwareConcurrency: number;
}

export interface EngineSelectionResult {
  activeEngine: ActiveComputeEngine;
  fallbackReason: string | null;
  performanceWarning: string | null;
  capabilities: ComputeCapabilities;
}

export async function probeComputeCapabilities(): Promise<ComputeCapabilities> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      hasWebGPU: false,
      webGpuAdapterName: null,
      hasWebGL2: false,
      hasFloatColorBuffer: false,
      hasHalfFloatColorBuffer: false,
      isSoftwareRenderer: false,
      rendererName: null,
      maxTextureSize: 0,
      hasWebWorkers: false,
      hardwareConcurrency: 1,
    };
  }

  let hasWebGPU = false;
  let webGpuAdapterName: string | null = null;
  try {
    const navGpu = (
      navigator as Navigator & {
        gpu?: { requestAdapter?: () => Promise<{ info?: { description?: string; architecture?: string } } | null> };
      }
    ).gpu;
    if (navGpu?.requestAdapter) {
      const adapter = await navGpu.requestAdapter();
      if (adapter) {
        hasWebGPU = true;
        webGpuAdapterName = adapter.info?.description || adapter.info?.architecture || 'WebGPU Adapter';
      }
    }
  } catch {
    hasWebGPU = false;
  }

  let hasWebGL2 = false;
  let hasFloatColorBuffer = false;
  let hasHalfFloatColorBuffer = false;
  let isSoftwareRenderer = false;
  let rendererName: string | null = null;
  let maxTextureSize = 2048;

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      hasWebGL2 = true;
      hasFloatColorBuffer = Boolean(gl.getExtension('EXT_color_buffer_float'));
      hasHalfFloatColorBuffer = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      rendererName = String(gl.getParameter(param) || '');
      isSoftwareRenderer = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    hasWebGL2 = false;
  }

  return {
    hasWebGPU,
    webGpuAdapterName,
    hasWebGL2,
    hasFloatColorBuffer,
    hasHalfFloatColorBuffer,
    isSoftwareRenderer,
    rendererName,
    maxTextureSize,
    hasWebWorkers: typeof Worker !== 'undefined',
    hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2,
  };
}

export function selectComputeEngine(
  preference: ComputeEnginePreference,
  qualityTier: QualityTier,
  caps: ComputeCapabilities
): EngineSelectionResult {
  let activeEngine: ActiveComputeEngine = 'cpu-sync';
  let fallbackReason: string | null = null;

  const canGpuWebGL2 =
    caps.hasWebGL2 &&
    (caps.hasFloatColorBuffer || caps.hasHalfFloatColorBuffer) &&
    !caps.isSoftwareRenderer;

  if (preference === 'webgpu') {
    if (caps.hasWebGPU && !caps.isSoftwareRenderer) {
      activeEngine = 'webgpu';
    } else if (canGpuWebGL2) {
      activeEngine = 'webgl2';
      fallbackReason = 'WebGPU adapter unavailable; fell back to WebGL2 GPU ping-pong compute.';
    } else if (caps.hasWebWorkers) {
      activeEngine = 'cpu-worker';
      fallbackReason = 'WebGPU unavailable; fell back to Double-Precision CPU Web Worker.';
    } else {
      activeEngine = 'cpu-sync';
      fallbackReason = 'WebGPU & Workers unavailable; running CPU reference solver.';
    }
  } else if (preference === 'webgl2') {
    if (caps.hasWebGL2 && (caps.hasFloatColorBuffer || caps.hasHalfFloatColorBuffer)) {
      activeEngine = 'webgl2';
    } else if (caps.hasWebWorkers) {
      activeEngine = 'cpu-worker';
      fallbackReason = 'WebGL2 float render targets unavailable; fell back to CPU Web Worker.';
    } else {
      activeEngine = 'cpu-sync';
    }
  } else if (preference === 'cpu-worker') {
    activeEngine = caps.hasWebWorkers ? 'cpu-worker' : 'cpu-sync';
    if (!caps.hasWebWorkers) {
      fallbackReason = 'Web Workers unavailable in this runtime; running synchronous CPU solver.';
    }
  } else if (preference === 'cpu-sync') {
    activeEngine = 'cpu-sync';
  } else {
    if (caps.hasWebGPU && !caps.isSoftwareRenderer) {
      activeEngine = 'webgpu';
    } else if (canGpuWebGL2) {
      activeEngine = 'webgl2';
    } else if (caps.hasWebWorkers) {
      activeEngine = 'cpu-worker';
    } else {
      activeEngine = 'cpu-sync';
    }
  }

  let performanceWarning: string | null = null;
  const cellCount = QUALITY_PRESETS[qualityTier].nx * QUALITY_PRESETS[qualityTier].nz;
  if (caps.isSoftwareRenderer && (qualityTier === 'HIGH' || qualityTier === 'ULTRA')) {
    performanceWarning = `Software renderer detected (${caps.rendererName ?? 'SwiftShader'}). ${qualityTier} grid (${cellCount.toLocaleString()} cells) may reduce FPS; Medium or Low recommended.`;
  } else if (activeEngine === 'cpu-sync' && qualityTier === 'ULTRA') {
    performanceWarning = `ULTRA grid (${cellCount.toLocaleString()} cells) running on single-threaded CPU; consider HIGH or MEDIUM for 60 FPS.`;
  }

  return {
    activeEngine,
    fallbackReason,
    performanceWarning,
    capabilities: caps,
  };
}
