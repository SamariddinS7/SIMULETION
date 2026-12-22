import { macroTerrainHeightAt } from './hydrology';
import { ScenarioDefinition, WEATHER_PRESETS, WeatherPresetId } from './types';
import type { WorldInfrastructurePlan } from './worldInfrastructure';

export type DayNightPhase = 'dawn' | 'day' | 'dusk' | 'night';

export interface AtmosphereState {
  phase: DayNightPhase;
  hours: number;
  sunDir: [number, number, number];
  sunColorHex: number;
  sunIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimIntensity: number;
  horizonHex: number;
  midSkyHex: number;
  zenithHex: number;
  fogDensity: number;
  exposure: number;
  cloudCover: number;
  cloudDarkness: number;
  rainIntensity: number;
  /** Surface wetness [0..1] driving asphalt sheen & puddle specular contrast */
  wetness: number;
  /** City window & street-lamp glow factor [0..1] */
  nightLightFactor: number;
  beaconBoost: number;
}

export interface UrbanCameraAnchor {
  posX: number;
  posY: number;
  posZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface UrbanCameraAnchors {
  streetLevel: UrbanCameraAnchor;
  bridgeView: UrbanCameraAnchor;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHexColor(a: number, b: number, t: number): number {
  const k = clamp01(t);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

export function normalizeHours(hours: number): number {
  if (!Number.isFinite(hours)) return 14;
  const m = hours % 24;
  return m < 0 ? m + 24 : m;
}

export function formatClockHHMM(hours: number): string {
  const norm = normalizeHours(hours);
  const totalMinutes = Math.floor(norm * 60 + 0.0001) % 1440;
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// Keyframe solar/sky states across 24h (interpolated smoothly around the clock)
interface SkyKeyframe {
  hour: number;
  horizonHex: number;
  midSkyHex: number;
  zenithHex: number;
  sunColorHex: number;
  sunIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimIntensity: number;
  exposure: number;
  fogDensity: number;
}

const SOLAR_KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0.0,
    horizonHex: 0x0b1222,
    midSkyHex: 0x080e1d,
    zenithHex: 0x040712,
    sunColorHex: 0x80a8e8,
    sunIntensity: 0.56,
    hemiSkyHex: 0x2a4068,
    hemiGroundHex: 0x0f1419,
    hemiIntensity: 0.44,
    rimIntensity: 0.48,
    exposure: 0.96,
    fogDensity: 0.00011,
  },
  {
    hour: 4.8,
    horizonHex: 0x10182b,
    midSkyHex: 0x0c1428,
    zenithHex: 0x060b18,
    sunColorHex: 0x8cb0eb,
    sunIntensity: 0.54,
    hemiSkyHex: 0x2e456d,
    hemiGroundHex: 0x11161b,
    hemiIntensity: 0.45,
    rimIntensity: 0.48,
    exposure: 0.96,
    fogDensity: 0.000115,
  },
  {
    hour: 6.25, // Dawn golden pink/apricot
    horizonHex: 0x9b6456,
    midSkyHex: 0x4b5678,
    zenithHex: 0x17294f,
    sunColorHex: 0xffa86c,
    sunIntensity: 1.48,
    hemiSkyHex: 0x9aa9cc,
    hemiGroundHex: 0x2d2420,
    hemiIntensity: 0.68,
    rimIntensity: 0.66,
    exposure: 1.04,
    fogDensity: 0.000095,
  },
  {
    hour: 8.5,
    horizonHex: 0x5c829e,
    midSkyHex: 0x3b72a8,
    zenithHex: 0x163868,
    sunColorHex: 0xffe8c4,
    sunIntensity: 1.92,
    hemiSkyHex: 0xbbe0fa,
    hemiGroundHex: 0x2c392d,
    hemiIntensity: 0.92,
    rimIntensity: 0.65,
    exposure: 1.08,
    fogDensity: 0.000068,
  },
  {
    hour: 13.5, // Clear afternoon peak matching baseline
    horizonHex: 0x4c7391,
    midSkyHex: 0x336ba3,
    zenithHex: 0x12305e,
    sunColorHex: 0xfff1d6,
    sunIntensity: 2.05,
    hemiSkyHex: 0xbbe1fa,
    hemiGroundHex: 0x2d3a2f,
    hemiIntensity: 0.98,
    rimIntensity: 0.68,
    exposure: 1.1,
    fogDensity: 0.000062,
  },
  {
    hour: 17.0,
    horizonHex: 0x6b7180,
    midSkyHex: 0x3d5b86,
    zenithHex: 0x162d55,
    sunColorHex: 0xffd29d,
    sunIntensity: 1.85,
    hemiSkyHex: 0xaec4e4,
    hemiGroundHex: 0x2f2f2b,
    hemiIntensity: 0.82,
    rimIntensity: 0.68,
    exposure: 1.06,
    fogDensity: 0.000078,
  },
  {
    hour: 18.75, // Dusk sunset amber
    horizonHex: 0x7c4f44,
    midSkyHex: 0x3a2e4d,
    zenithHex: 0x0e1a36,
    sunColorHex: 0xff9b5e,
    sunIntensity: 1.56,
    hemiSkyHex: 0x6c6e98,
    hemiGroundHex: 0x241d1c,
    hemiIntensity: 0.58,
    rimIntensity: 0.72,
    exposure: 1.02,
    fogDensity: 0.000105,
  },
  {
    hour: 20.2,
    horizonHex: 0x1a2338,
    midSkyHex: 0x10182d,
    zenithHex: 0x070d1d,
    sunColorHex: 0x8eaee6,
    sunIntensity: 0.68,
    hemiSkyHex: 0x344a70,
    hemiGroundHex: 0x14181e,
    hemiIntensity: 0.48,
    rimIntensity: 0.52,
    exposure: 0.98,
    fogDensity: 0.000112,
  },
  {
    hour: 24.0,
    horizonHex: 0x0b1222,
    midSkyHex: 0x080e1d,
    zenithHex: 0x040712,
    sunColorHex: 0x80a8e8,
    sunIntensity: 0.56,
    hemiSkyHex: 0x2a4068,
    hemiGroundHex: 0x0f1419,
    hemiIntensity: 0.44,
    rimIntensity: 0.48,
    exposure: 0.96,
    fogDensity: 0.00011,
  },
];

export function computeAtmosphereState(
  timeOfDayHours: number,
  weatherPresetId: WeatherPresetId,
  out?: AtmosphereState
): AtmosphereState {
  const h = normalizeHours(timeOfDayHours);
  const weather = WEATHER_PRESETS[weatherPresetId] ?? WEATHER_PRESETS.clear;

  // Locate surrounding solar keyframes
  let k0 = SOLAR_KEYFRAMES[0];
  let k1 = SOLAR_KEYFRAMES[1];
  for (let i = 0; i < SOLAR_KEYFRAMES.length - 1; i++) {
    if (h >= SOLAR_KEYFRAMES[i].hour && h <= SOLAR_KEYFRAMES[i + 1].hour) {
      k0 = SOLAR_KEYFRAMES[i];
      k1 = SOLAR_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.hour - k0.hour);
  const rawT = clamp01((h - k0.hour) / span);
  const t = rawT * rawT * (3 - 2 * rawT);

  // Solar arc angle: rises at 06:00 (east +X), zenith near 13:00, sets at 19:00 (west -X)
  const solarAngle = ((h - 6.0) / 13.0) * Math.PI;
  const isDaySun = h >= 5.3 && h <= 19.7;
  let sx: number;
  let sy: number;
  let sz: number;
  if (isDaySun) {
    sx = Math.cos(solarAngle) * 44;
    sy = Math.max(5.5, Math.sin(solarAngle) * 46);
    sz = -26 + Math.sin(solarAngle * 0.5) * 6;
  } else {
    // High moonlight arc at night so silhouettes & wet surfaces sparkle cleanly
    const nightPhase = h > 19.7 ? (h - 19.7) / 9.6 : (h + 4.3) / 9.6;
    const moonAng = clamp01(nightPhase) * Math.PI;
    sx = Math.cos(moonAng) * 34;
    sy = Math.max(14, Math.sin(moonAng) * 38);
    sz = 24;
  }
  const slen = Math.max(0.001, Math.hypot(sx, sy, sz));
  sx /= slen;
  sy /= slen;
  sz /= slen;

  // Base solar sky values
  let horizonHex = lerpHexColor(k0.horizonHex, k1.horizonHex, t);
  let midSkyHex = lerpHexColor(k0.midSkyHex, k1.midSkyHex, t);
  let zenithHex = lerpHexColor(k0.zenithHex, k1.zenithHex, t);
  let sunColorHex = lerpHexColor(k0.sunColorHex, k1.sunColorHex, t);
  let sunIntensity = lerp(k0.sunIntensity, k1.sunIntensity, t);
  let hemiSkyHex = lerpHexColor(k0.hemiSkyHex, k1.hemiSkyHex, t);
  let hemiGroundHex = lerpHexColor(k0.hemiGroundHex, k1.hemiGroundHex, t);
  let hemiIntensity = lerp(k0.hemiIntensity, k1.hemiIntensity, t);
  let rimIntensity = lerp(k0.rimIntensity, k1.rimIntensity, t);
  let exposure = lerp(k0.exposure, k1.exposure, t);
  let fogDensity = lerp(k0.fogDensity, k1.fogDensity, t);

  // Twilight night-light glow factor (0 in full sun, 1 at night)
  const eveningGlow = smoothstep(17.1, 19.4, h);
  const morningFade = 1 - smoothstep(5.3, 7.2, h);
  let nightLightFactor = clamp01(Math.max(eveningGlow, morningFade));

  // Weather layering on top of current hour
  let cloudCover = 0.42;
  let cloudDarkness = lerp(0.55, 0.0, 1 - nightLightFactor);
  let rainIntensity = weather.rainIntensity;
  let wetness = 0.0;
  let beaconBoost = lerp(1.0, 2.75, nightLightFactor);

  if (weather.id === 'storm') {
    const stormBlend = 0.78;
    horizonHex = lerpHexColor(horizonHex, weather.horizonHex, stormBlend);
    midSkyHex = lerpHexColor(midSkyHex, weather.midSkyHex, stormBlend);
    zenithHex = lerpHexColor(zenithHex, weather.zenithHex, stormBlend);
    sunColorHex = lerpHexColor(sunColorHex, weather.sunColorHex, 0.65);
    sunIntensity = sunIntensity * 0.42 + 0.14;
    hemiSkyHex = lerpHexColor(hemiSkyHex, weather.hemiSkyHex, 0.68);
    hemiGroundHex = lerpHexColor(hemiGroundHex, weather.hemiGroundHex, 0.6);
    hemiIntensity = Math.min(hemiIntensity, 0.78) * 0.85 + 0.12;
    fogDensity = Math.max(fogDensity, weather.fogDensity);
    exposure = Math.min(exposure, 0.96);
    cloudCover = weather.cloudCover;
    cloudDarkness = Math.max(cloudDarkness, weather.cloudDarkness);
    wetness = 1.0;
    // Heavy daytime storms turn on city windows & street lamps
    nightLightFactor = Math.max(nightLightFactor, 0.76);
    beaconBoost = Math.max(beaconBoost, weather.beaconBoost);
  } else if (weather.id === 'fog') {
    const fogBlend = 0.72;
    horizonHex = lerpHexColor(horizonHex, weather.horizonHex, fogBlend * (1 - nightLightFactor * 0.65));
    midSkyHex = lerpHexColor(midSkyHex, weather.midSkyHex, fogBlend * (1 - nightLightFactor * 0.65));
    zenithHex = lerpHexColor(zenithHex, weather.zenithHex, fogBlend * (1 - nightLightFactor * 0.6));
    sunIntensity *= 0.62;
    fogDensity = Math.max(fogDensity, weather.fogDensity);
    cloudCover = weather.cloudCover;
    cloudDarkness = Math.max(cloudDarkness * 0.6, weather.cloudDarkness);
    wetness = 0.28;
    nightLightFactor = Math.max(nightLightFactor, 0.35);
    beaconBoost = Math.max(beaconBoost, weather.beaconBoost);
  } else if (weather.id === 'dusk') {
    // Dusk preset enriches sunset warmth while respecting manual hour extremes
    const duskBoost = 1 - Math.abs(nightLightFactor - 0.5) * 0.4;
    horizonHex = lerpHexColor(horizonHex, weather.horizonHex, 0.55 * duskBoost);
    midSkyHex = lerpHexColor(midSkyHex, weather.midSkyHex, 0.5 * duskBoost);
    sunColorHex = lerpHexColor(sunColorHex, weather.sunColorHex, 0.5);
    fogDensity = Math.max(fogDensity, weather.fogDensity * 0.9);
    cloudCover = Math.max(cloudCover, weather.cloudCover);
    cloudDarkness = Math.max(cloudDarkness, weather.cloudDarkness);
    wetness = 0.14;
    nightLightFactor = Math.max(nightLightFactor, 0.58);
    beaconBoost = Math.max(beaconBoost, weather.beaconBoost);
  }

  let phase: DayNightPhase;
  if (h >= 5.2 && h < 7.6) phase = 'dawn';
  else if (h >= 7.6 && h < 17.5) phase = 'day';
  else if (h >= 17.5 && h < 20.0) phase = 'dusk';
  else phase = 'night';

  if (out) {
    out.phase = phase;
    out.hours = h;
    out.sunDir[0] = sx;
    out.sunDir[1] = sy;
    out.sunDir[2] = sz;
    out.sunColorHex = sunColorHex;
    out.sunIntensity = sunIntensity;
    out.hemiSkyHex = hemiSkyHex;
    out.hemiGroundHex = hemiGroundHex;
    out.hemiIntensity = hemiIntensity;
    out.rimIntensity = rimIntensity;
    out.horizonHex = horizonHex;
    out.midSkyHex = midSkyHex;
    out.zenithHex = zenithHex;
    out.fogDensity = fogDensity;
    out.exposure = exposure;
    out.cloudCover = cloudCover;
    out.cloudDarkness = cloudDarkness;
    out.rainIntensity = rainIntensity;
    out.wetness = wetness;
    out.nightLightFactor = nightLightFactor;
    out.beaconBoost = beaconBoost;
    return out;
  }

  return {
    phase,
    hours: h,
    sunDir: [sx, sy, sz],
    sunColorHex,
    sunIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    rimIntensity,
    horizonHex,
    midSkyHex,
    zenithHex,
    fogDensity,
    exposure,
    cloudCover,
    cloudDarkness,
    rainIntensity,
    wetness,
    nightLightFactor,
    beaconBoost,
  };
}

/**
 * Resolves safe, grounded urban camera anchors directly from the infrastructure plan
 * so Street Level and Valley Bridge presets work cleanly across all 5 scenarios.
 */
export function resolveUrbanCameraAnchors(
  plan: WorldInfrastructurePlan,
  scenario: ScenarioDefinition
): UrbanCameraAnchors {
  // Street Level: eye-height view along a main north-town avenue facing crosswalks, buildings & traffic
  const northAve =
    plan.roads.find((r) => r.id.includes('north') && r.kind === 'town_avenue' && r.points.length >= 6) ??
    plan.roads.find((r) => r.hasSidewalks && !r.isBridge && r.points.length >= 6) ??
    plan.roads[0];

  let streetLevel: UrbanCameraAnchor;
  if (northAve && northAve.points.length >= 4) {
    const midIdx = Math.floor(northAve.points.length * 0.45);
    const lookIdx = Math.min(northAve.points.length - 1, midIdx + 4);
    const p0 = northAve.points[midIdx];
    const p1 = northAve.points[lookIdx];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const sideOffset = northAve.widthM * 0.5 + 1.9;
    const camX = p0.x + nx * sideOffset;
    const camZ = p0.z + nz * sideOffset;
    const groundY = Math.max(p0.y, macroTerrainHeightAt(camX, camZ, scenario));
    streetLevel = {
      posX: camX,
      posY: groundY + 4.4,
      posZ: camZ,
      targetX: p1.x + nx * 1.2,
      targetY: Math.max(p1.y, macroTerrainHeightAt(p1.x, p1.z, scenario)) + 4.8,
      targetZ: p1.z + nz * 1.2,
    };
  } else {
    const fc = plan.coastAnchors.foothillNorthCenter;
    const gy = Math.max(1.0, macroTerrainHeightAt(fc.x, fc.z, scenario));
    streetLevel = {
      posX: fc.x - 45,
      posY: gy + 5.5,
      posZ: fc.z,
      targetX: fc.x + 25,
      targetY: gy + 6.0,
      targetZ: fc.z,
    };
  }

  // Valley Bridge: dramatic elevated deck view overlooking arch ribs, river current & twin-bank towns
  const bridge = plan.roads.find((r) => r.isBridge && r.points.length >= 4);
  let bridgeView: UrbanCameraAnchor;
  if (bridge && bridge.points.length >= 4) {
    const first = bridge.points[0];
    const mid = bridge.points[Math.floor(bridge.points.length * 0.5)];
    const deckY = bridge.bridgeDeckY ?? mid.y;
    bridgeView = {
      posX: mid.x + 42,
      posY: deckY + 26,
      posZ: first.z + (mid.z - first.z) * 0.25,
      targetX: mid.x - 8,
      targetY: Math.max(2, deckY - 6),
      targetZ: mid.z + 20,
    };
  } else {
    const bc = plan.coastAnchors.bridgeCenter;
    bridgeView = {
      posX: bc.x + 55,
      posY: 42,
      posZ: bc.z - 90,
      targetX: bc.x,
      targetY: 8,
      targetZ: bc.z + 20,
    };
  }

  return { streetLevel, bridgeView };
}
