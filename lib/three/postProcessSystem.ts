import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ResolvedGraphicsQuality } from '@/lib/three/graphicsQuality';

export interface PostProcessController {
  configure: (quality: ResolvedGraphicsQuality) => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  render: (collectAccurateInfo: boolean) => void;
  isAoActive: () => boolean;
  dispose: () => void;
}

export function createPostProcessController(params: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  initialWidth: number;
  initialHeight: number;
  initialQuality: ResolvedGraphicsQuality;
}): PostProcessController {
  const { renderer, scene, camera } = params;
  let width = Math.max(2, params.initialWidth);
  let height = Math.max(2, params.initialHeight);
  let pixelRatio = renderer.getPixelRatio();
  let quality = params.initialQuality;
  let disposed = false;

  let composer: EffectComposer | null = null;
  let gtaoPass: GTAOPass | null = null;
  let outputPass: OutputPass | null = null;
  const hiddenAoCache: THREE.Object3D[] = [];

  function shouldHideFromAoGbuffer(obj: THREE.Object3D): boolean {
    if (!obj.visible) return false;
    if (obj.userData?.excludeFromAo) return true;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh && !(obj as THREE.InstancedMesh).isInstancedMesh) return false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m) continue;
      if (m.blending === THREE.AdditiveBlending) return true;
      if (m.side === THREE.BackSide) return true; // e.g., sky dome sphere
      if (m.transparent && !m.depthWrite) return true; // light beams, halos, raindrops, decals
    }
    return false;
  }

  function destroyComposer(): void {
    if (gtaoPass) {
      gtaoPass.dispose();
      gtaoPass = null;
    }
    if (outputPass) {
      outputPass.dispose();
      outputPass = null;
    }
    if (composer) {
      composer.dispose();
      composer = null;
    }
  }

  function applyAoSizes(): void {
    if (!composer || !gtaoPass) return;
    const aoW = Math.max(64, Math.round(width * pixelRatio * quality.aoResolutionScale));
    const aoH = Math.max(64, Math.round(height * pixelRatio * quality.aoResolutionScale));
    gtaoPass.setSize(aoW, aoH);
  }

  function syncAoParameters(): void {
    if (!gtaoPass) return;
    gtaoPass.blendIntensity = quality.aoBlendIntensity;
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.updateGtaoMaterial({
      radius: quality.aoRadius,
      distanceExponent: 1.8,
      thickness: 1.25,
      distanceFallOff: 0.9,
      scale: quality.aoScale,
      samples: Math.max(4, quality.aoSamples),
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      radiusExponent: 2,
      rings: 2,
      samples: Math.min(16, Math.max(4, quality.aoSamples)),
    });
  }

  function buildComposer(): void {
    destroyComposer();
    if (!quality.postProcessEnabled || !quality.aoEnabled || quality.isSoftwareGl) {
      return;
    }

    const effComposer = new EffectComposer(renderer);
    effComposer.setPixelRatio(pixelRatio);
    effComposer.setSize(width, height);

    const rPass = new RenderPass(scene, camera);
    const aoPass = new GTAOPass(scene, camera, width, height);
    aoPass.output = GTAOPass.OUTPUT.Default;

    // Wrap GTAOPass render so transparent/additive beams, halos, raindrops, and sky dome do not darken AO
    const rawAoRender = aoPass.render.bind(aoPass);
    aoPass.render = (r, writeBuf, readBuf, dt, maskActive) => {
      hiddenAoCache.length = 0;
      scene.traverse((obj) => {
        if (shouldHideFromAoGbuffer(obj)) {
          obj.visible = false;
          hiddenAoCache.push(obj);
        }
      });
      try {
        rawAoRender(r, writeBuf, readBuf, dt, maskActive);
      } finally {
        for (let i = 0; i < hiddenAoCache.length; i++) {
          hiddenAoCache[i].visible = true;
        }
        hiddenAoCache.length = 0;
      }
    };

    const oPass = new OutputPass();

    effComposer.addPass(rPass);
    effComposer.addPass(aoPass);
    effComposer.addPass(oPass);

    composer = effComposer;
    gtaoPass = aoPass;
    outputPass = oPass;

    syncAoParameters();
    applyAoSizes();
  }

  function configure(nextQuality: ResolvedGraphicsQuality): void {
    if (disposed) return;
    const prevAo = quality.postProcessEnabled && quality.aoEnabled && !quality.isSoftwareGl;
    const nextAo =
      nextQuality.postProcessEnabled && nextQuality.aoEnabled && !nextQuality.isSoftwareGl;
    const resScaleChanged = quality.aoResolutionScale !== nextQuality.aoResolutionScale;
    const samplesChanged =
      quality.aoSamples !== nextQuality.aoSamples ||
      quality.aoRadius !== nextQuality.aoRadius ||
      quality.aoScale !== nextQuality.aoScale ||
      quality.aoBlendIntensity !== nextQuality.aoBlendIntensity;

    quality = nextQuality;

    if (!nextAo) {
      if (prevAo) destroyComposer();
      return;
    }

    if (!prevAo || !composer) {
      buildComposer();
      return;
    }

    if (samplesChanged) {
      syncAoParameters();
    }
    if (resScaleChanged) {
      applyAoSizes();
    }
  }

  function resize(nextWidth: number, nextHeight: number, nextPixelRatio: number): void {
    width = Math.max(2, nextWidth);
    height = Math.max(2, nextHeight);
    pixelRatio = nextPixelRatio;
    if (composer) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      applyAoSizes();
    }
  }

  function render(collectAccurateInfo: boolean): void {
    if (disposed) return;
    if (!composer || !gtaoPass) {
      renderer.render(scene, camera);
      return;
    }

    // Preserve accurate scene + pass draw calls across multi-pass EffectComposer for ?perf=1
    if (collectAccurateInfo) {
      const prevAutoReset = renderer.info.autoReset;
      renderer.info.autoReset = false;
      renderer.info.reset();
      try {
        composer.render();
      } finally {
        renderer.info.autoReset = prevAutoReset;
      }
      return;
    }

    composer.render();
  }

  function dispose(): void {
    disposed = true;
    destroyComposer();
    hiddenAoCache.length = 0;
  }

  buildComposer();

  return {
    configure,
    resize,
    render,
    isAoActive: () => composer !== null && gtaoPass !== null,
    dispose,
  };
}
