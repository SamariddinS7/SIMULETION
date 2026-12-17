/**
 * Zero-Net-Volume Wind Capillary / Gerstner Surface Ripple Layer
 */

export interface GerstnerComponent {
  dirX: number;
  dirZ: number;
  wavelengthM: number;
  steepness: number;
}

const BASE_COMPONENTS: GerstnerComponent[] = [
  { dirX: 0.92, dirZ: 0.39, wavelengthM: 9.5, steepness: 0.14 },
  { dirX: 0.65, dirZ: 0.76, wavelengthM: 5.2, steepness: 0.12 },
  { dirX: 0.35, dirZ: -0.94, wavelengthM: 3.1, steepness: 0.09 },
];

export function evaluateSurfaceWaveDisplacement(
  x: number,
  z: number,
  timeS: number,
  waterDepthM: number,
  windSpeedMps: number,
  windDirDeg: number,
  gravityMps2 = 9.81
): { dy: number; dnx: number; dnz: number } {
  if (waterDepthM <= 0.15) {
    return { dy: 0, dnx: 0, dnz: 0 };
  }

  const windFactor = Math.min(1.0, Math.max(0.08, windSpeedMps / 14.0));
  const depthDamp = Math.min(1.0, (waterDepthM - 0.15) / 1.5);
  const wRad = (windDirDeg * Math.PI) / 180.0;
  const sinW = Math.sin(wRad);
  const cosW = Math.cos(wRad);

  let dy = 0;
  let dhdx = 0;
  let dhdz = 0;

  for (let idx = 0; idx < BASE_COMPONENTS.length; idx++) {
    const c = BASE_COMPONENTS[idx];
    const kxDir = c.dirX * cosW - c.dirZ * sinW;
    const kzDir = c.dirX * sinW + c.dirZ * cosW;
    const k = (2.0 * Math.PI) / c.wavelengthM;
    const omega = Math.sqrt(gravityMps2 * k * Math.tanh(k * Math.min(waterDepthM, 30.0)));
    const amp = 0.035 * c.wavelengthM * c.steepness * windFactor * depthDamp;

    const phase = k * (kxDir * x + kzDir * z) - omega * timeS + idx * 1.3;
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);

    dy += amp * sinP;
    dhdx += amp * k * kxDir * cosP;
    dhdz += amp * k * kzDir * cosP;
  }

  return { dy, dnx: -dhdx, dnz: -dhdz };
}
