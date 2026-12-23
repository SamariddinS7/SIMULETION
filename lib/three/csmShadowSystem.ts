import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import type { ResolvedGraphicsQuality } from '@/lib/three/graphicsQuality';

const ORIG_LIGHTS_FRAGMENT_BEGIN = THREE.ShaderChunk.lights_fragment_begin;
const ORIG_LIGHTS_PARS_BEGIN = THREE.ShaderChunk.lights_pars_begin;

interface MaterialEntry {
  origOnBeforeCompile: THREE.Material['onBeforeCompile'];
  origCacheKey: THREE.Material['customProgramCacheKey'];
  attachedSignature: string | null;
}

export interface CsmShadowController {
  registerMaterial: (material: THREE.Material | null | undefined) => void;
  registerObjectTree: (root: THREE.Object3D) => void;
  configure: (quality: ResolvedGraphicsQuality) => void;
  updateSun: (sunDirTowardSky: THREE.Vector3, sunColorHex: number, sunIntensity: number) => void;
  update: () => void;
  updateFrustums: () => void;
  isActive: () => boolean;
  dispose: () => void;
}

const _lightTravelDir = new THREE.Vector3();

function isCsmEligibleMaterial(mat: THREE.Material): boolean {
  const anyMat = mat as THREE.Material & {
    isMeshStandardMaterial?: boolean;
    isMeshPhysicalMaterial?: boolean;
    isMeshPhongMaterial?: boolean;
    isMeshLambertMaterial?: boolean;
  };
  if (
    !anyMat.isMeshStandardMaterial &&
    !anyMat.isMeshPhysicalMaterial &&
    !anyMat.isMeshPhongMaterial &&
    !anyMat.isMeshLambertMaterial
  ) {
    return false;
  }
  if (mat.blending === THREE.AdditiveBlending) return false;
  if (mat.transparent && !mat.depthWrite) return false;
  return true;
}

export function createCsmShadowController(params: {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  fallbackSunLight: THREE.DirectionalLight;
  initialQuality: ResolvedGraphicsQuality;
}): CsmShadowController {
  const { scene, camera, fallbackSunLight } = params;
  const registry = new Map<THREE.Material, MaterialEntry>();
  let csm: CSM | null = null;
  let activeQuality = params.initialQuality;
  let disposed = false;

  const lastSunDir = new THREE.Vector3(34, 38, -26).normalize();
  let lastSunColorHex = 0xfff1d6;
  let lastSunIntensity = 2.05;

  function applyCsmToEntry(mat: THREE.Material, entry: MaterialEntry, instance: CSM): void {
    const sig = `${instance.cascades}:${instance.fade ? 1 : 0}`;
    if (entry.attachedSignature === sig) return;

    // Detach previous wrapper first if cascades changed
    if (entry.attachedSignature !== null) {
      detachCsmFromEntry(mat, entry, false);
    }

    const origCompile = entry.origOnBeforeCompile;
    const origKey = entry.origCacheKey;

    instance.setupMaterial(mat);
    const csmCompile = mat.onBeforeCompile;

    mat.onBeforeCompile = (shader, renderer) => {
      if (origCompile) {
        origCompile.call(mat, shader, renderer);
      }
      if (csmCompile) {
        csmCompile.call(mat, shader, renderer);
      }
    };
    mat.customProgramCacheKey = () => {
      const base = origKey ? origKey.call(mat) : '';
      return `${base}|csm:${sig}`;
    };

    entry.attachedSignature = sig;
    mat.needsUpdate = true;
  }

  function detachCsmFromEntry(
    mat: THREE.Material,
    entry: MaterialEntry,
    markNeedsUpdate = true
  ): void {
    if (entry.attachedSignature === null) return;
    mat.onBeforeCompile = entry.origOnBeforeCompile;
    mat.customProgramCacheKey = entry.origCacheKey;
    if (mat.defines) {
      delete mat.defines.USE_CSM;
      delete mat.defines.CSM_CASCADES;
      delete mat.defines.CSM_FADE;
    }
    entry.attachedSignature = null;
    if (markNeedsUpdate) {
      mat.needsUpdate = true;
    }
  }

  function tearDownCsm(): void {
    for (const [mat, entry] of registry.entries()) {
      detachCsmFromEntry(mat, entry, true);
    }
    if (csm) {
      csm.remove();
      csm.dispose();
      csm = null;
    }
    THREE.ShaderChunk.lights_fragment_begin = ORIG_LIGHTS_FRAGMENT_BEGIN;
    THREE.ShaderChunk.lights_pars_begin = ORIG_LIGHTS_PARS_BEGIN;
  }

  function syncLightParams(instance: CSM): void {
    // Clamp vertical elevation slightly so horizontal twilight shadows don't stretch to infinity
    _lightTravelDir.copy(lastSunDir).negate();
    if (_lightTravelDir.y > -0.14) {
      _lightTravelDir.y = -0.14;
      _lightTravelDir.normalize();
    }
    instance.lightDirection.copy(_lightTravelDir);
    for (let i = 0; i < instance.lights.length; i++) {
      const light = instance.lights[i];
      light.color.setHex(lastSunColorHex);
      light.intensity = lastSunIntensity;
      light.shadow.bias = -0.00045;
      light.shadow.normalBias = 0.032;
    }
  }

  function buildCsm(quality: ResolvedGraphicsQuality): void {
    tearDownCsm();
    if (!quality.csmEnabled || !quality.shadowsEnabled || quality.isSoftwareGl) {
      fallbackSunLight.visible = true;
      fallbackSunLight.castShadow = quality.shadowsEnabled && !quality.isSoftwareGl;
      fallbackSunLight.color.setHex(lastSunColorHex);
      fallbackSunLight.intensity = lastSunIntensity;
      fallbackSunLight.position.copy(lastSunDir).multiplyScalar(560);
      return;
    }

    fallbackSunLight.visible = false;
    fallbackSunLight.castShadow = false;

    _lightTravelDir.copy(lastSunDir).negate();
    if (_lightTravelDir.y > -0.14) {
      _lightTravelDir.y = -0.14;
      _lightTravelDir.normalize();
    }

    const instance = new CSM({
      maxFar: quality.csmMaxFar,
      cascades: quality.csmCascades,
      mode: 'practical',
      parent: scene,
      shadowMapSize: quality.csmShadowMapSize,
      lightDirection: _lightTravelDir.clone(),
      lightIntensity: lastSunIntensity,
      lightNear: 1,
      lightFar: 3200,
      lightMargin: 280,
      shadowBias: -0.00045,
      camera,
    });
    instance.fade = true;
    syncLightParams(instance);
    instance.updateFrustums();
    csm = instance;

    for (const [mat, entry] of registry.entries()) {
      applyCsmToEntry(mat, entry, instance);
    }
  }

  function registerMaterial(material: THREE.Material | null | undefined): void {
    if (!material || disposed) return;
    if (!isCsmEligibleMaterial(material)) return;

    let entry = registry.get(material);
    if (!entry) {
      entry = {
        origOnBeforeCompile: material.onBeforeCompile,
        origCacheKey: material.customProgramCacheKey,
        attachedSignature: null,
      };
      registry.set(material, entry);
    }

    if (csm) {
      applyCsmToEntry(material, entry, csm);
    }
  }

  function registerObjectTree(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh && !(obj as THREE.InstancedMesh).isInstancedMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (let i = 0; i < mats.length; i++) {
        registerMaterial(mats[i]);
      }
    });
  }

  function configure(quality: ResolvedGraphicsQuality): void {
    if (disposed) return;
    const needsRebuild =
      !activeQuality ||
      activeQuality.csmEnabled !== quality.csmEnabled ||
      activeQuality.csmCascades !== quality.csmCascades ||
      activeQuality.csmShadowMapSize !== quality.csmShadowMapSize ||
      activeQuality.csmMaxFar !== quality.csmMaxFar ||
      activeQuality.shadowsEnabled !== quality.shadowsEnabled ||
      activeQuality.isSoftwareGl !== quality.isSoftwareGl;

    activeQuality = quality;
    if (needsRebuild) {
      buildCsm(quality);
    }
  }

  function updateSun(
    sunDirTowardSky: THREE.Vector3,
    sunColorHex: number,
    sunIntensity: number
  ): void {
    lastSunDir.copy(sunDirTowardSky).normalize();
    lastSunColorHex = sunColorHex;
    lastSunIntensity = sunIntensity;

    if (csm) {
      syncLightParams(csm);
    } else {
      fallbackSunLight.visible = true;
      fallbackSunLight.position.copy(lastSunDir).multiplyScalar(560);
      fallbackSunLight.color.setHex(sunColorHex);
      fallbackSunLight.intensity = sunIntensity;
    }
  }

  function update(): void {
    if (csm) {
      csm.update();
    }
  }

  function updateFrustums(): void {
    if (csm) {
      csm.updateFrustums();
    }
  }

  function dispose(): void {
    disposed = true;
    tearDownCsm();
    registry.clear();
  }

  // Initialize state cleanly
  buildCsm(activeQuality);

  return {
    registerMaterial,
    registerObjectTree,
    configure,
    updateSun,
    update,
    updateFrustums,
    isActive: () => csm !== null,
    dispose,
  };
}
