import * as THREE from 'three';

export interface WeatherRainSystem {
  group: THREE.Group;
  update: (
    cameraPos: THREE.Vector3,
    dt: number,
    elapsed: number,
    rainIntensity: number,
    windSpeedMps: number,
    nightLightFactor?: number
  ) => number; // returns lightning flash intensity [0..1]
  dispose: () => void;
}

function createSplashMistTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
    grad.addColorStop(0, 'rgba(218, 232, 248, 0.72)');
    grad.addColorStop(0.5, 'rgba(180, 206, 232, 0.28)');
    grad.addColorStop(1, 'rgba(180, 206, 232, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight camera-anchored 3D falling rain streaks, ground-splash mist haze,
 * and distant storm lightning pulse. Zero GC inside the render loop.
 */
export function createWeatherRainSystem(isSoftwareGl: boolean): WeatherRainSystem {
  const group = new THREE.Group();
  group.name = 'WeatherRainSystem';
  group.visible = false;

  const dropCount = isSoftwareGl ? 420 : 1650;
  const spanX = 148;
  const spanY = 98;
  const spanZ = 148;

  const offsets = new Float32Array(dropCount * 3);
  const speeds = new Float32Array(dropCount);
  const positions = new Float32Array(dropCount * 6);

  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < dropCount; i++) {
    offsets[i * 3] = (rand() - 0.5) * spanX;
    offsets[i * 3 + 1] = rand() * spanY;
    offsets[i * 3 + 2] = (rand() - 0.5) * spanZ;
    speeds[i] = 38 + rand() * 20;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);

  const mat = new THREE.LineBasicMaterial({
    color: 0xc2d8ee,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 10;
  group.add(lines);

  // Camera-local low splash / storm spray mist particles
  const mistCount = isSoftwareGl ? 48 : 140;
  const mistOffsets = new Float32Array(mistCount * 3);
  const mistPositions = new Float32Array(mistCount * 3);
  const mistPhases = new Float32Array(mistCount);
  for (let i = 0; i < mistCount; i++) {
    mistOffsets[i * 3] = (rand() - 0.5) * 115;
    mistOffsets[i * 3 + 1] = rand() * 14;
    mistOffsets[i * 3 + 2] = (rand() - 0.5) * 115;
    mistPhases[i] = rand() * Math.PI * 2;
  }
  const mistGeo = new THREE.BufferGeometry();
  const mistAttr = new THREE.BufferAttribute(mistPositions, 3);
  mistAttr.setUsage(THREE.DynamicDrawUsage);
  mistGeo.setAttribute('position', mistAttr);

  const mistTex = createSplashMistTexture();
  const mistMat = new THREE.PointsMaterial({
    map: mistTex,
    color: 0xbcd0e4,
    size: 4.8,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  mistPoints.renderOrder = 9;
  group.add(mistPoints);

  let nextFlashTime = 6.5;
  let flashEndTime = -1;

  return {
    group,
    update: (cameraPos, dt, elapsed, rainIntensity, windSpeedMps, nightLightFactor = 0) => {
      if (rainIntensity <= 0.02) {
        group.visible = false;
        return 0;
      }

      group.visible = true;
      // Night storm rain catches crisp cool moonlight & warm city scatter
      mat.opacity = Math.min(0.62, 0.22 + rainIntensity * 0.36);
      mat.color.setRGB(
        0.74 - nightLightFactor * 0.08,
        0.84 - nightLightFactor * 0.06,
        0.95
      );
      mistMat.opacity = Math.min(0.28, 0.06 + rainIntensity * 0.2);

      const safeDt = Math.min(0.08, Math.max(0.001, dt));
      const slantX = Math.max(-15, Math.min(15, windSpeedMps * 0.68));
      const slantZ = Math.max(-8, Math.min(8, windSpeedMps * 0.28));
      const streakLen = 3.0 + rainIntensity * 1.75;
      const halfX = spanX * 0.5;
      const halfZ = spanZ * 0.5;

      for (let i = 0; i < dropCount; i++) {
        const i3 = i * 3;
        const fall = speeds[i] * safeDt;
        offsets[i3 + 1] -= fall;
        offsets[i3] += slantX * safeDt * 0.92;
        offsets[i3 + 2] += slantZ * safeDt * 0.92;

        if (offsets[i3 + 1] < 0) {
          offsets[i3 + 1] += spanY;
          offsets[i3] = ((offsets[i3] + halfX + 1000) % spanX) - halfX;
          offsets[i3 + 2] = ((offsets[i3 + 2] + halfZ + 1000) % spanZ) - halfZ;
        }
        if (offsets[i3] > halfX) offsets[i3] -= spanX;
        else if (offsets[i3] < -halfX) offsets[i3] += spanX;
        if (offsets[i3 + 2] > halfZ) offsets[i3 + 2] -= spanZ;
        else if (offsets[i3 + 2] < -halfZ) offsets[i3 + 2] += spanZ;

        const wx = cameraPos.x + offsets[i3];
        const wy = Math.max(0.5, cameraPos.y - 34 + offsets[i3 + 1]);
        const wz = cameraPos.z + offsets[i3 + 2];

        const p6 = i * 6;
        positions[p6] = wx;
        positions[p6 + 1] = wy;
        positions[p6 + 2] = wz;
        positions[p6 + 3] = wx - slantX * 0.09;
        positions[p6 + 4] = wy + streakLen;
        positions[p6 + 5] = wz - slantZ * 0.09;
      }
      posAttr.needsUpdate = true;

      // Update drifting low splash haze near camera ground plane
      const mHalf = 57.5;
      for (let i = 0; i < mistCount; i++) {
        const m3 = i * 3;
        mistOffsets[m3] += slantX * safeDt * 0.45;
        mistOffsets[m3 + 2] += slantZ * safeDt * 0.45;
        if (mistOffsets[m3] > mHalf) mistOffsets[m3] -= mHalf * 2;
        else if (mistOffsets[m3] < -mHalf) mistOffsets[m3] += mHalf * 2;
        if (mistOffsets[m3 + 2] > mHalf) mistOffsets[m3 + 2] -= mHalf * 2;
        else if (mistOffsets[m3 + 2] < -mHalf) mistOffsets[m3 + 2] += mHalf * 2;

        const bob = Math.sin(elapsed * 2.2 + mistPhases[i]) * 1.4;
        mistPositions[m3] = cameraPos.x + mistOffsets[m3];
        mistPositions[m3 + 1] = Math.max(0.8, cameraPos.y - 12 + mistOffsets[m3 + 1] + bob);
        mistPositions[m3 + 2] = cameraPos.z + mistOffsets[m3 + 2];
      }
      mistAttr.needsUpdate = true;

      // Occasional crisp storm lightning flash pulse
      if (elapsed >= nextFlashTime) {
        flashEndTime = elapsed + 0.21;
        nextFlashTime = elapsed + 7.2 + (Math.sin(elapsed * 12.7) * 0.5 + 0.5) * 8.5;
      }
      if (elapsed <= flashEndTime) {
        const rem = (flashEndTime - elapsed) / 0.21;
        return Math.sin(rem * Math.PI) * 0.95 * rainIntensity;
      }
      return 0;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      mistTex.dispose();
    },
  };
}
