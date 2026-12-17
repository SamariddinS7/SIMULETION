'use client';

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { validateGltfBinary } from '@/lib/models/gltfValidation';
import { computeModelPlacementTransform } from '@/lib/models/placement';

let cachedDracoLoader: DRACOLoader | null = null;
let meshoptReadyPromise: Promise<void> | null = null;

async function ensureMeshoptReady(): Promise<void> {
  if (!meshoptReadyPromise) {
    meshoptReadyPromise = MeshoptDecoder.ready
      ? MeshoptDecoder.ready.catch(() => {})
      : Promise.resolve();
  }
  await meshoptReadyPromise;
}

function getSharedDracoLoader(): DRACOLoader {
  if (!cachedDracoLoader) {
    cachedDracoLoader = new DRACOLoader();
    cachedDracoLoader.setDecoderPath('/draco/');
  }
  return cachedDracoLoader;
}

export async function createConfiguredGLTFLoader(): Promise<GLTFLoader> {
  await ensureMeshoptReady();

  const manager = new THREE.LoadingManager();
  manager.onError = (url) => {
    console.warn('GLTFLoader asset warning for:', url);
  };

  const loader = new GLTFLoader(manager);
  loader.setDRACOLoader(getSharedDracoLoader());
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

export interface LoadedGltfAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export async function loadGltfAssetFromArrayBuffer(
  buffer: ArrayBuffer,
  resourcePath = ''
): Promise<LoadedGltfAsset> {
  const check = validateGltfBinary(buffer);
  if (!check.valid) {
    throw new Error(check.reason);
  }
  const loader = await createConfiguredGLTFLoader();
  return new Promise((resolve, reject) => {
    const copy = buffer.slice(0);
    loader.parse(
      copy,
      resourcePath,
      (gltf) =>
        resolve({
          scene: gltf.scene,
          animations: Array.isArray(gltf.animations) ? gltf.animations : [],
        }),
      (err) => reject(err)
    );
  });
}

export async function loadGltfFromArrayBuffer(
  buffer: ArrayBuffer,
  resourcePath = ''
): Promise<THREE.Group> {
  const asset = await loadGltfAssetFromArrayBuffer(buffer, resourcePath);
  return asset.scene;
}

export async function loadGltfFromUrl(url: string): Promise<THREE.Group> {
  const loader = await createConfiguredGLTFLoader();

  try {
    const res = await fetch(url);
    if (res.ok) {
      const buffer = await res.arrayBuffer();
      const check = validateGltfBinary(buffer);
      if (!check.valid) {
        throw new Error(check.reason);
      }
      const basePath =
        url.startsWith('blob:') || url.startsWith('data:')
          ? ''
          : url.substring(0, url.lastIndexOf('/') + 1);
      return await new Promise((resolve, reject) => {
        loader.parse(
          buffer,
          basePath,
          (gltf) => resolve(gltf.scene),
          (err) => reject(err)
        );
      });
    }
  } catch (err) {
    if (url.startsWith('blob:') || url.startsWith('data:')) {
      throw err;
    }
    // Fall back to standard loader.load below for remote URLs
  }

  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err)
    );
  });
}

export function enableShadowsAndNormalizeModel(
  root: THREE.Group,
  options: {
    name?: string;
    targetSizeM: number;
    anchorPos: { x: number; y: number; z: number };
    scaleMultiplier?: number;
    rotationDeg?: number;
    waterSurfaceY?: number | null;
  }
): THREE.Group {
  if (options.name) {
    root.name = options.name;
  }

  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) {
          mat.needsUpdate = true;
        }
      }
    }
  });

  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) {
    root.position.set(options.anchorPos.x, options.anchorPos.y, options.anchorPos.z);
    return root;
  }

  const tf = computeModelPlacementTransform(
    {
      minX: box.min.x,
      minY: box.min.y,
      minZ: box.min.z,
      maxX: box.max.x,
      maxY: box.max.y,
      maxZ: box.max.z,
    },
    options.targetSizeM,
    options.anchorPos,
    options.scaleMultiplier ?? 1,
    options.rotationDeg ?? 0,
    options.waterSurfaceY
  );

  root.scale.setScalar(tf.uniformScale);
  root.rotation.set(0, tf.rotationYRad, 0);
  root.position.set(tf.positionX, tf.positionY, tf.positionZ);
  root.updateMatrixWorld(true);

  return root;
}

import { createConcreteTextures } from '@/lib/dam/materials';
import { GlacialDamInfo, MOUNTAIN_LAKE_SURFACE_Y } from '@/lib/sim/hydrology';

export interface CustomDamProfile {
  upstreamWallXAt: (zRel: number) => number;
  downstreamToeX: number;
}

const _tmpVec = new THREE.Vector3();

function isPinkMagentaRgb(r: number, g: number, b: number): boolean {
  return r > g * 1.13 && b > g * 1.07 && (r - g > 0.08 || b - g > 0.06);
}

function neutralizePinkMapTexture(
  tex: THREE.Texture | null | undefined,
  concreteMap: THREE.CanvasTexture
): THREE.Texture | null {
  if (!tex || !tex.image) return null;
  const img = tex.image as CanvasImageSource & { width?: number; height?: number };
  const w = Number(img.width ?? 0);
  const h = Number(img.height ?? 0);
  if (w < 4 || h < 4) return null;

  try {
    const probe = document.createElement('canvas');
    probe.width = 64;
    probe.height = 64;
    const pctx = probe.getContext('2d');
    if (!pctx) return null;
    pctx.drawImage(img, 0, 0, 64, 64);
    const pdata = pctx.getImageData(0, 0, 64, 64).data;
    let pinkHits = 0;
    for (let i = 0; i < pdata.length; i += 4) {
      const r = pdata[i] / 255;
      const g = pdata[i + 1] / 255;
      const b = pdata[i + 2] / 255;
      if (isPinkMagentaRgb(r, g, b)) pinkHits++;
    }
    if (pinkHits < 64 * 64 * 0.04) {
      return null;
    }

    const outW = Math.min(512, w);
    const outH = Math.min(512, h);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, outW, outH);
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const data = imgData.data;

    const concreteImg = concreteMap.image as HTMLCanvasElement | undefined;
    let cData: Uint8ClampedArray | null = null;
    if (concreteImg) {
      const cProbe = document.createElement('canvas');
      cProbe.width = outW;
      cProbe.height = outH;
      const cCtx = cProbe.getContext('2d');
      if (cCtx) {
        cCtx.drawImage(concreteImg, 0, 0, outW, outH);
        cData = cCtx.getImageData(0, 0, outW, outH).data;
      }
    }

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Weathered architectural concrete luma
      const luma = 0.34 * r + 0.46 * g + 0.20 * b;
      const cVal = cData ? cData[i] : 132;
      const blended = Math.min(255, Math.max(40, luma * 0.56 + cVal * 0.44));
      data[i] = Math.round(blended * 0.99);
      data[i + 1] = Math.round(blended * 1.0);
      data[i + 2] = Math.round(blended * 1.02);
    }
    ctx.putImageData(imgData, 0, 0);

    const cleanTex = new THREE.CanvasTexture(canvas);
    cleanTex.colorSpace = THREE.SRGBColorSpace;
    cleanTex.wrapS = tex.wrapS;
    cleanTex.wrapT = tex.wrapT;
    cleanTex.flipY = tex.flipY;
    cleanTex.needsUpdate = true;
    return cleanTex;
  } catch {
    return null;
  }
}

export function sanitizeAndProfileCustomDamModel(
  root: THREE.Group,
  dam: GlacialDamInfo,
  userRotationDeg = 0
): CustomDamProfile {
  root.updateMatrixWorld(true);
  const overallBox = new THREE.Box3().setFromObject(root);
  const overallSpan = overallBox.getSize(new THREE.Vector3()).length();

  const concreteTex = createConcreteTextures();
  const createdMaterials: THREE.Material[] = [];

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    // 1. Prune tiny disconnected debris shards floating near lower wing corners
    if (overallSpan > 1) {
      const meshBox = new THREE.Box3().setFromObject(mesh);
      const meshSpan = meshBox.getSize(new THREE.Vector3()).length();
      const centerZ = 0.5 * (meshBox.min.z + meshBox.max.z);
      if (
        meshSpan < overallSpan * 0.085 &&
        Math.abs(centerZ - dam.z) > dam.widthM * 0.32 &&
        meshBox.max.y < dam.baseBedY + 42
      ) {
        mesh.visible = false;
        return;
      }
    }

    // 2. Neutralize pink/magenta vertex colors into concrete mineral shading
    const colorAttr = mesh.geometry?.getAttribute('color') as
      | THREE.BufferAttribute
      | undefined;
    if (colorAttr && colorAttr.itemSize >= 3) {
      let pinkVerts = 0;
      const sampleCount = Math.min(colorAttr.count, 500);
      const step = Math.max(1, Math.floor(colorAttr.count / sampleCount));
      for (let i = 0; i < colorAttr.count; i += step) {
        const r = colorAttr.getX(i);
        const g = colorAttr.getY(i);
        const b = colorAttr.getZ(i);
        if (isPinkMagentaRgb(r, g, b)) pinkVerts++;
      }
      if (pinkVerts > sampleCount * 0.05) {
        for (let i = 0; i < colorAttr.count; i++) {
          const r = colorAttr.getX(i);
          const g = colorAttr.getY(i);
          const b = colorAttr.getZ(i);
          const luma = Math.max(0.28, Math.min(0.86, 0.25 * r + 0.58 * g + 0.17 * b));
          const gray = 0.56 + luma * 0.36;
          colorAttr.setXYZ(i, gray * 0.99, gray, gray * 1.02);
        }
        colorAttr.needsUpdate = true;
      }
    }

    // 3. Upgrade/sanitize pink materials to authentic weathered concrete PBR
    const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats = rawMats.map((raw) => {
      if (!raw) return raw;
      const std = raw as THREE.MeshStandardMaterial;
      const cleanMap = neutralizePinkMapTexture(std.map, concreteTex.map);
      const baseColor = std.color ? std.color.clone() : new THREE.Color(0x9ca3af);
      const isPinkTint = isPinkMagentaRgb(baseColor.r, baseColor.g, baseColor.b);
      if (isPinkTint || cleanMap) {
        baseColor.setHex(0xb5bcc4);
      }

      if (cleanMap || isPinkTint || (std.roughness ?? 1) < 0.65) {
        const concreteMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          map: cleanMap ?? std.map ?? concreteTex.map,
          roughnessMap: std.roughnessMap ?? concreteTex.roughnessMap,
          bumpMap: std.bumpMap ?? concreteTex.bumpMap,
          bumpScale: 0.22,
          roughness: Math.max(0.82, std.roughness ?? 0.86),
          metalness: Math.min(0.06, std.metalness ?? 0.03),
          vertexColors: Boolean(colorAttr),
          side: std.side,
        });
        createdMaterials.push(concreteMat);
        return concreteMat;
      }

      std.roughness = Math.max(0.8, std.roughness ?? 0.85);
      std.metalness = Math.min(0.08, std.metalness ?? 0.03);
      if (std.emissive) std.emissive.setHex(0x000000);
      std.needsUpdate = true;
      return std;
    });

    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });

  // 4. Seat dam base 4m deep into bedrock so zero gap beneath wings
  root.position.y -= 4.0;
  root.updateMatrixWorld(true);

  // 5. Measure actual upstream water-contact face X & downstream toe X across Z
  const binCount = 33;
  const zHalf = dam.widthM * 0.52;
  const binMinX = new Float64Array(binCount).fill(Infinity);
  const binMaxX = new Float64Array(binCount).fill(-Infinity);
  let toeSumX = 0;
  let toeMaxX = -Infinity;
  let toeCount = 0;

  let centerCrestSumX = 0;
  let centerCrestCount = 0;
  let flankCrestSumX = 0;
  let flankCrestCount = 0;

  const samplePoints = (cb: (wx: number, wy: number, wz: number) => void) => {
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      const mesh = obj as THREE.Mesh;
      const pos = mesh.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) return;
      const step = Math.max(1, Math.floor(pos.count / 9000));
      for (let i = 0; i < pos.count; i += step) {
        _tmpVec.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        cb(_tmpVec.x, _tmpVec.y, _tmpVec.z);
      }
    });
  };

  // Orient arch convex toward -X reservoir when user did not manually rotate
  if (Math.abs(userRotationDeg) < 1) {
    samplePoints((wx, wy, wz) => {
      if (wy < dam.crestY - 24) return;
      const absZ = Math.abs(wz - dam.z);
      if (absZ < 38) {
        centerCrestSumX += wx;
        centerCrestCount++;
      } else if (absZ > 95 && absZ < zHalf) {
        flankCrestSumX += wx;
        flankCrestCount++;
      }
    });
    if (centerCrestCount > 10 && flankCrestCount > 10) {
      const centerAvg = centerCrestSumX / centerCrestCount;
      const flankAvg = flankCrestSumX / flankCrestCount;
      // If center bows downstream (+X) instead of upstream (-X), flip 180 deg around dam pivot
      if (centerAvg > flankAvg + 8) {
        root.rotation.y += Math.PI;
        root.updateMatrixWorld(true);
        const reBox = new THREE.Box3().setFromObject(root);
        const reCenter = reBox.getCenter(new THREE.Vector3());
        root.position.x += dam.x - reCenter.x;
        root.position.z += dam.z - reCenter.z;
        root.updateMatrixWorld(true);
      }
    }
  }

  samplePoints((wx, wy, wz) => {
    const zRel = wz - dam.z;
    if (wy >= MOUNTAIN_LAKE_SURFACE_Y - 12 && wy <= MOUNTAIN_LAKE_SURFACE_Y + 8) {
      const t = Math.max(0, Math.min(0.9999, (zRel + zHalf) / (2 * zHalf)));
      const b = Math.floor(t * binCount);
      if (wx < binMinX[b]) binMinX[b] = wx;
      if (wx > binMaxX[b]) binMaxX[b] = wx;
    }
    if (wy >= dam.baseBedY - 2 && wy <= dam.baseBedY + 24 && Math.abs(zRel) <= 24) {
      toeSumX += wx;
      if (wx > toeMaxX) toeMaxX = wx;
      toeCount++;
    }
  });

  // Fill empty edge bins from nearest populated bin
  const fallbackStopX = dam.x - 16;
  for (let b = 0; b < binCount; b++) {
    if (!Number.isFinite(binMinX[b])) {
      let found = fallbackStopX;
      let foundMax = dam.x;
      for (let d = 1; d < binCount; d++) {
        if (b - d >= 0 && Number.isFinite(binMinX[b - d])) {
          found = binMinX[b - d];
          foundMax = binMaxX[b - d];
          break;
        }
        if (b + d < binCount && Number.isFinite(binMinX[b + d])) {
          found = binMinX[b + d];
          foundMax = binMaxX[b + d];
          break;
        }
      }
      binMinX[b] = found;
      binMaxX[b] = foundMax;
    }
  }

  const stopPerBin = new Float64Array(binCount);
  for (let b = 0; b < binCount; b++) {
    // Keep reservoir water tucked 1.5m into upstream face and strictly behind downstream face
    stopPerBin[b] = Math.min(binMinX[b] + 1.5, binMaxX[b] - 4.0);
  }

  const upstreamWallXAt = (zRel: number): number => {
    const u = Math.max(0, Math.min(1, (zRel + zHalf) / (2 * zHalf)));
    const f = u * (binCount - 1);
    const i0 = Math.min(binCount - 2, Math.floor(f));
    const frac = f - i0;
    return stopPerBin[i0] * (1 - frac) + stopPerBin[i0 + 1] * frac;
  };

  const downstreamToeX =
    toeCount > 0
      ? Math.max(dam.x - 6, Math.min(dam.x + 56, 0.35 * (toeSumX / toeCount) + 0.65 * toeMaxX))
      : dam.x + 8;

  return {
    upstreamWallXAt,
    downstreamToeX,
  };
}

export function disposeThreeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.aoMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    }
  });
}
