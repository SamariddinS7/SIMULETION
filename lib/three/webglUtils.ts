import * as THREE from 'three';

let cachedSoftwareWebGL: boolean | null = null;

export function resetSoftwareWebGLCacheForTests(): void {
  cachedSoftwareWebGL = null;
}

export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareWebGL !== null) {
    return cachedSoftwareWebGL;
  }
  if (typeof document === 'undefined') {
    cachedSoftwareWebGL = true;
    return cachedSoftwareWebGL;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (!gl) {
      cachedSoftwareWebGL = true;
      return cachedSoftwareWebGL;
    }

    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    const lower = rendererStr.toLowerCase();

    const isSoftware =
      lower.includes('swiftshader') ||
      lower.includes('llvmpipe') ||
      lower.includes('software') ||
      lower.includes('softpipe') ||
      lower.includes('microsoft basic render');

    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();

    cachedSoftwareWebGL = isSoftware;
    return cachedSoftwareWebGL;
  } catch {
    cachedSoftwareWebGL = true;
    return cachedSoftwareWebGL;
  }
}

export function isRendererContextLost(
  renderer: THREE.WebGLRenderer | null | undefined
): boolean {
  if (!renderer) return true;
  try {
    const gl = renderer.getContext();
    if (!gl) return true;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function canRenderToHalfFloatFBO(
  renderer: THREE.WebGLRenderer | null | undefined
): boolean {
  if (!renderer || isRendererContextLost(renderer)) return false;
  try {
    const gl = renderer.getContext();
    if (!gl) return false;
    return Boolean(
      gl.getExtension('EXT_color_buffer_half_float') ||
        gl.getExtension('EXT_color_buffer_float')
    );
  } catch {
    return false;
  }
}

export function attachWebGLContextHandlers(
  renderer: THREE.WebGLRenderer,
  onContextLost: () => void,
  onContextRestored: () => void
): () => void {
  const dom = renderer.domElement;
  const handleLost = (e: Event) => {
    e.preventDefault();
    onContextLost();
  };
  const handleRestored = () => {
    onContextRestored();
  };

  dom.addEventListener('webglcontextlost', handleLost);
  dom.addEventListener('webglcontextrestored', handleRestored);

  return () => {
    dom.removeEventListener('webglcontextlost', handleLost);
    dom.removeEventListener('webglcontextrestored', handleRestored);
  };
}
