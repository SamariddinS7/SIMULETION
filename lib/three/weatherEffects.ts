import * as THREE from 'three';

export interface WeatherRainSystem {
  group: THREE.Group;
  update: (
    cameraPos: THREE.Vector3,
    dt: number,
    elapsed: number,
    rainIntensity: number,
    windSpeedMps: number
  ) => number; // returns lightning flash intensity [0..1]
  dispose: () => void;
}

/**
 * Lightweight camera-anchored 3D falling rain streaks + distant storm lightning pulse.
 * Zero GC inside the render loop.
 */
export function createWeatherRainSystem(isSoftwareGl: boolean): WeatherRainSystem {
  const group = new THREE.Group();
  group.name = 'WeatherRainSystem';
  group.visible = false;

  const dropCount = isSoftwareGl ? 320 : 1200;
  const spanX = 140;
  const spanY = 95;
  const spanZ = 140;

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
    speeds[i] = 36 + rand() * 18;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);

  const mat = new THREE.LineBasicMaterial({
    color: 0xbdd4eb,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 10;
  group.add(lines);

  let nextFlashTime = 6.5;
  let flashEndTime = -1;

  return {
    group,
    update: (cameraPos, dt, elapsed, rainIntensity, windSpeedMps) => {
      if (rainIntensity <= 0.02) {
        group.visible = false;
        return 0;
      }

      group.visible = true;
      mat.opacity = Math.min(0.55, 0.18 + rainIntensity * 0.34);

      const safeDt = Math.min(0.08, Math.max(0.001, dt));
      const slantX = Math.max(-14, Math.min(14, windSpeedMps * 0.65));
      const slantZ = Math.max(-8, Math.min(8, windSpeedMps * 0.25));
      const streakLen = 2.6 + rainIntensity * 1.4;
      const halfX = spanX * 0.5;
      const halfZ = spanZ * 0.5;

      for (let i = 0; i < dropCount; i++) {
        const i3 = i * 3;
        const fall = speeds[i] * safeDt;
        offsets[i3 + 1] -= fall;
        offsets[i3] += slantX * safeDt * 0.9;
        offsets[i3 + 2] += slantZ * safeDt * 0.9;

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
        const wy = Math.max(0.5, cameraPos.y - 32 + offsets[i3 + 1]);
        const wz = cameraPos.z + offsets[i3 + 2];

        const p6 = i * 6;
        positions[p6] = wx;
        positions[p6 + 1] = wy;
        positions[p6 + 2] = wz;
        positions[p6 + 3] = wx - slantX * 0.085;
        positions[p6 + 4] = wy + streakLen;
        positions[p6 + 5] = wz - slantZ * 0.085;
      }
      posAttr.needsUpdate = true;

      // Occasional crisp storm lightning flash pulse
      if (elapsed >= nextFlashTime) {
        flashEndTime = elapsed + 0.19;
        nextFlashTime = elapsed + 7.5 + (Math.sin(elapsed * 12.7) * 0.5 + 0.5) * 9.0;
      }
      if (elapsed <= flashEndTime) {
        const rem = (flashEndTime - elapsed) / 0.19;
        return Math.sin(rem * Math.PI) * 0.9 * rainIntensity;
      }
      return 0;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
