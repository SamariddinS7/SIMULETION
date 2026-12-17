/**
 * Depth-Dependent Underwater Scattering, Fog Attenuation & Submersion Camera Filter
 */

import * as THREE from 'three';
import { bilinearSampleField } from '../physics/WaterGrid';
import { WaterFieldState } from '../physics/WaterState';

export function applyUnderwaterCameraEffects(params: {
  scene: THREE.Scene;
  camera: THREE.Camera;
  state: WaterFieldState;
  underwaterModeEnabled: boolean;
  turbidity: number;
  baseHorizonHex: number;
  baseFogDensity: number;
}): { isSubmerged: boolean; submergenceDepthM: number } {
  const { scene, camera, state, underwaterModeEnabled, turbidity, baseHorizonHex, baseFogDensity } =
    params;

  const camPos = camera.position;
  const h = bilinearSampleField(state.spec, state.h, camPos.x, camPos.z);
  const eta = bilinearSampleField(state.spec, state.eta, camPos.x, camPos.z);

  const submergenceDepthM = h > 0.15 ? eta - camPos.y : -1;
  const isSubmerged = submergenceDepthM > 0.05 || underwaterModeEnabled;

  if (isSubmerged) {
    const depth = Math.max(0.5, submergenceDepthM > 0 ? submergenceDepthM : 2.5);
    const underwaterColor = new THREE.Color(0x0b3948).lerp(
      new THREE.Color(0x28382c),
      Math.min(0.85, turbidity)
    );
    scene.background = underwaterColor;
    const density = 0.018 + turbidity * 0.045 + Math.min(0.025, depth * 0.002);
    scene.fog = new THREE.FogExp2(underwaterColor.getHex(), density);
    return { isSubmerged: true, submergenceDepthM: depth };
  }

  scene.background = new THREE.Color(baseHorizonHex);
  scene.fog = new THREE.FogExp2(baseHorizonHex, baseFogDensity);
  return { isSubmerged: false, submergenceDepthM: 0 };
}
