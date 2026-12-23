export type GraphicsQualityPreset = 'low' | 'medium' | 'high';

export interface ResolvedGraphicsQuality {
  preset: GraphicsQualityPreset;
  isSoftwareGl: boolean;
  shadowsEnabled: boolean;
  csmEnabled: boolean;
  csmCascades: number;
  csmShadowMapSize: number;
  csmMaxFar: number;
  aoEnabled: boolean;
  aoSamples: number;
  aoRadius: number;
  aoScale: number;
  aoBlendIntensity: number;
  aoResolutionScale: number;
  postProcessEnabled: boolean;
  pixelRatioCap: number;
  maxAnisotropyCap: number;
  refractionEnabled: boolean;
  causticsEnabled: boolean;
}

const STORAGE_KEY = 'hydrotwin_graphics_quality_v1';

export function resolveGraphicsQuality(
  preset: GraphicsQualityPreset,
  isSoftwareGl: boolean
): ResolvedGraphicsQuality {
  if (isSoftwareGl) {
    // Software WebGL (SwiftShader/llvmpipe): strictly disable CSM & GTAO & shadow maps
    return {
      preset,
      isSoftwareGl: true,
      shadowsEnabled: false,
      csmEnabled: false,
      csmCascades: 0,
      csmShadowMapSize: 512,
      csmMaxFar: 800,
      aoEnabled: false,
      aoSamples: 0,
      aoRadius: 1.5,
      aoScale: 1.0,
      aoBlendIntensity: 0,
      aoResolutionScale: 0.5,
      postProcessEnabled: false,
      pixelRatioCap: 1.0,
      maxAnisotropyCap: 1,
      refractionEnabled: false,
      causticsEnabled: false,
    };
  }

  if (preset === 'low') {
    return {
      preset: 'low',
      isSoftwareGl: false,
      shadowsEnabled: true,
      csmEnabled: false,
      csmCascades: 0,
      csmShadowMapSize: 1024,
      csmMaxFar: 900,
      aoEnabled: false,
      aoSamples: 0,
      aoRadius: 1.5,
      aoScale: 1.0,
      aoBlendIntensity: 0,
      aoResolutionScale: 0.5,
      postProcessEnabled: false,
      pixelRatioCap: 1.25,
      maxAnisotropyCap: 4,
      refractionEnabled: false,
      causticsEnabled: false,
    };
  }

  if (preset === 'medium') {
    return {
      preset: 'medium',
      isSoftwareGl: false,
      shadowsEnabled: true,
      csmEnabled: true,
      csmCascades: 2,
      csmShadowMapSize: 1024,
      csmMaxFar: 1300,
      aoEnabled: true,
      aoSamples: 8,
      aoRadius: 2.2,
      aoScale: 1.15,
      aoBlendIntensity: 0.72,
      aoResolutionScale: 0.6,
      postProcessEnabled: true,
      pixelRatioCap: 1.5,
      maxAnisotropyCap: 8,
      refractionEnabled: true,
      causticsEnabled: true,
    };
  }

  // 'high'
  return {
    preset: 'high',
    isSoftwareGl: false,
    shadowsEnabled: true,
    csmEnabled: true,
    csmCascades: 3,
    csmShadowMapSize: 2048,
    csmMaxFar: 1750,
    aoEnabled: true,
    aoSamples: 16,
    aoRadius: 2.6,
    aoScale: 1.25,
    aoBlendIntensity: 0.82,
    aoResolutionScale: 0.75,
    postProcessEnabled: true,
    pixelRatioCap: 2.0,
    maxAnisotropyCap: 16,
    refractionEnabled: true,
    causticsEnabled: true,
  };
}

export function loadGraphicsQualityPreset(): GraphicsQualityPreset {
  if (typeof window === 'undefined') return 'high';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high') {
      return raw;
    }
  } catch {
    // Ignore storage failures in sandboxed contexts
  }
  return 'high';
}

export function saveGraphicsQualityPreset(preset: GraphicsQualityPreset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, preset);
  } catch {
    // Ignore storage failures
  }
}
