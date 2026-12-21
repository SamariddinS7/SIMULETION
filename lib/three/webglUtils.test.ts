import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  attachWebGLContextHandlers,
  canRenderToHalfFloatFBO,
  detectSoftwareWebGL,
  isRendererContextLost,
  resetSoftwareWebGLCacheForTests,
} from './webglUtils';

test('webglUtils: detectSoftwareWebGL falls back safely when document is unavailable and caches probe', () => {
  resetSoftwareWebGLCacheForTests();
  assert.equal(detectSoftwareWebGL(), true);

  let contextLookups = 0;
  const origDocument = globalThis.document;
  try {
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({
        getContext: () => {
          contextLookups += 1;
          return {
            RENDERER: 0x1f01,
            MAX_TEXTURE_SIZE: 0x0d33,
            getExtension: (name: string) =>
              name === 'WEBGL_debug_renderer_info'
                ? { UNMASKED_RENDERER_WEBGL: 0x9246 }
                : name === 'WEBGL_lose_context'
                  ? { loseContext: () => {} }
                  : null,
            getParameter: (param: number) =>
              param === 0x9246 ? 'ANGLE (NVIDIA GeForce RTX 4080)' : 16384,
          };
        },
      }),
    };

    resetSoftwareWebGLCacheForTests();
    assert.equal(detectSoftwareWebGL(), false);
    assert.equal(detectSoftwareWebGL(), false);
    assert.equal(contextLookups, 1);

    resetSoftwareWebGLCacheForTests();
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({
        getContext: () => null,
      }),
    };
    assert.equal(detectSoftwareWebGL(), true);
  } finally {
    resetSoftwareWebGLCacheForTests();
    (globalThis as unknown as { document: unknown }).document = origDocument;
  }
});

test('webglUtils: isRendererContextLost and canRenderToHalfFloatFBO verify context and float FBO extensions', () => {
  assert.equal(isRendererContextLost(null), true);

  const healthyRenderer = {
    getContext: () => ({
      isContextLost: () => false,
      getExtension: (name: string) => (name === 'EXT_color_buffer_half_float' ? {} : null),
    }),
  } as unknown as THREE.WebGLRenderer;
  assert.equal(isRendererContextLost(healthyRenderer), false);
  assert.equal(canRenderToHalfFloatFBO(healthyRenderer), true);

  const noFloatFboRenderer = {
    getContext: () => ({
      isContextLost: () => false,
      getExtension: () => null,
    }),
  } as unknown as THREE.WebGLRenderer;
  assert.equal(canRenderToHalfFloatFBO(noFloatFboRenderer), false);

  const lostRenderer = {
    getContext: () => ({
      isContextLost: () => true,
      getExtension: () => ({}),
    }),
  } as unknown as THREE.WebGLRenderer;
  assert.equal(isRendererContextLost(lostRenderer), true);
  assert.equal(canRenderToHalfFloatFBO(lostRenderer), false);
});

test('webglUtils: attachWebGLContextHandlers prevents default on context loss and detaches cleanly', () => {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const mockRenderer = {
    domElement: {
      addEventListener: (type: string, fn: (e: Event) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: (e: Event) => void) => {
        listeners.get(type)?.delete(fn);
      },
    },
  } as unknown as THREE.WebGLRenderer;

  let lostCount = 0;
  let restoredCount = 0;
  const detach = attachWebGLContextHandlers(
    mockRenderer,
    () => {
      lostCount += 1;
    },
    () => {
      restoredCount += 1;
    }
  );

  let prevented = false;
  const lostEvent = {
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as Event;

  listeners.get('webglcontextlost')?.forEach((fn) => fn(lostEvent));
  listeners.get('webglcontextrestored')?.forEach((fn) => fn({} as Event));
  assert.equal(prevented, true);
  assert.equal(lostCount, 1);
  assert.equal(restoredCount, 1);

  detach();
  assert.equal(listeners.get('webglcontextlost')?.size ?? 0, 0);
  assert.equal(listeners.get('webglcontextrestored')?.size ?? 0, 0);
});
