import { GeoCoord, MissionConfig, ScenarioDefinition, Vec2 } from './types';

// Deterministic Mulberry32 PRNG for reproducible scenarios & replay
export function nextRandom(state: number): { value: number; nextState: number } {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState: (state + 0x6d2b79f5) | 0 };
}

export function gaussianNoise(
  state: number,
  mean = 0,
  stdDev = 1
): { value: number; nextState: number } {
  const r1 = nextRandom(state);
  const r2 = nextRandom(r1.nextState);
  const u1 = Math.max(1e-7, r1.value);
  const u2 = r2.value;
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return { value: mean + z0 * stdDev, nextState: r2.nextState };
}

// River centerline z(x) bends naturally across the valley
export function riverCenterZ(x: number, scenarioId: ScenarioDefinition['id']): number {
  if (scenarioId === 'urban_flood') {
    return 2.5 * Math.sin(x * 0.045);
  }
  if (scenarioId === 'mountain_flash') {
    return 4.5 * Math.sin(x * 0.065);
  }
  return 4.0 * Math.sin(x * 0.05);
}

// River channel derivative dz/dx
export function riverTangentAngle(x: number, scenarioId: ScenarioDefinition['id']): number {
  let dzdx = 0;
  if (scenarioId === 'urban_flood') {
    dzdx = 2.5 * 0.045 * Math.cos(x * 0.045);
  } else if (scenarioId === 'mountain_flash') {
    dzdx = 4.5 * 0.065 * Math.cos(x * 0.065);
  } else {
    dzdx = 4.0 * 0.05 * Math.cos(x * 0.05);
  }
  return Math.atan2(dzdx, 1);
}

// Terrain height outside water channel; negative inside river bed
export function groundHeightAt(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): number {
  const cz = riverCenterZ(x, scenario.id);
  const distFromCenter = Math.abs(z - cz);
  const halfW = macroRiverHalfWidth(x, scenario);

  if (distFromCenter <= halfW) {
    // Parabolic channel depth (max -3.2m at centerline)
    const norm = distFromCenter / halfW;
    return -3.2 * (1 - norm * norm);
  }

  // Floodplain bank rise with gentle natural topography
  const bankDist = distFromCenter - halfW;
  const slopeGain = scenario.id === 'mountain_flash' ? 0.34 : 0.16;
  const ridge =
    Math.min(7.5, bankDist * slopeGain) +
    0.55 * Math.sin(x * 0.12) * Math.cos(z * 0.14) +
    0.25 * Math.cos(x * 0.25 + z * 0.18);
  return Math.max(0.25, ridge);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Fast deterministic 2D lattice value noise for THREE.Terrain-style ridged multifractal synthesis
function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

// Ridged multifractal alpine terrain height (Musgrave ridged noise)
function ridgedAlpineFbm(x: number, z: number, seed: number): number {
  let sum = 0;
  let amp = 0.54;
  let freq = 0.00046;
  let weight = 1.0;

  for (let oct = 0; oct < 6; oct++) {
    const n = valueNoise2D(x * freq, z * freq, seed + oct * 19.3);
    let signal = 1.0 - Math.abs(2.0 * n - 1.0);
    signal = signal * signal * weight;
    weight = clamp01(signal * 1.9);
    sum += signal * amp;
    freq *= 2.06;
    amp *= 0.49;
  }
  return clamp01(sum);
}

// ============================================================================
// Alpine Glacial Lake (Ko'l), Snowmelt Tributary Streams (Irmoqlar), & Confluence
// ============================================================================
export const MOUNTAIN_LAKE_CENTER_X = -2580;
export const MOUNTAIN_LAKE_CENTER_Z = -120;
export const MOUNTAIN_LAKE_RADIUS_X = 320;
export const MOUNTAIN_LAKE_RADIUS_Z = 210;
export const MOUNTAIN_LAKE_SURFACE_Y = 408.0;

// Unified "Tabiiy to'q dengiz-ko'l rangi" linear RGB water palette shared across all water shaders
export const UNIFIED_WATER_PALETTE = {
  deepRgb: [0.012, 0.064, 0.112] as const,
  midRgb: [0.022, 0.108, 0.158] as const,
  shallowRgb: [0.036, 0.152, 0.198] as const,
  foamRgb: [0.84, 0.91, 0.96] as const,
} as const;

export interface MountainLakeInfo {
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  surfaceY: number;
  name: string;
}

export function getMountainLakeInfo(_scenario: ScenarioDefinition): MountainLakeInfo {
  return {
    centerX: MOUNTAIN_LAKE_CENTER_X,
    centerZ: MOUNTAIN_LAKE_CENTER_Z,
    radiusX: MOUNTAIN_LAKE_RADIUS_X,
    radiusZ: MOUNTAIN_LAKE_RADIUS_Z,
    surfaceY: MOUNTAIN_LAKE_SURFACE_Y,
    name: "Muzlik Ko'li",
  };
}

export const GLACIAL_DAM_X = -2080;
export const DAM_TAILWATER_SURFACE_Y = 349.5;

export interface GlacialDamInfo {
  x: number;
  z: number;
  crestY: number;
  baseBedY: number;
  widthM: number;
  spillwayCrestY: number;
  spillwayHalfWidthM: number;
}

function scenarioShiftZ(scenarioId: ScenarioDefinition['id']): number {
  if (scenarioId === 'mountain_flash') return 40;
  if (scenarioId === 'urban_flood') return -30;
  if (scenarioId === 'coastal_island_surge') return 15;
  return 0;
}

export function getGlacialDamInfo(scenario: ScenarioDefinition): GlacialDamInfo {
  const shiftZ = scenarioShiftZ(scenario.id);
  return {
    x: GLACIAL_DAM_X,
    z: MOUNTAIN_LAKE_CENTER_Z + shiftZ,
    crestY: 460.0,
    baseBedY: 346.0,
    widthM: 380.0,
    spillwayCrestY: 446.0,
    spillwayHalfWidthM: 48.0,
  };
}

export function damArchOffsetAt(zRel: number, widthM = 380.0): number {
  const halfSpan = widthM * 0.5;
  const u = Math.max(-1, Math.min(1, zRel / halfSpan));
  return -Math.cos(u * Math.PI * 0.5) * 22;
}

export function damReservoirUpstreamStopX(zRel: number, dam: GlacialDamInfo): number {
  const halfSpan = dam.widthM * 0.5;
  const u = Math.max(-1, Math.min(1, zRel / halfSpan));
  return dam.x + damArchOffsetAt(zRel, dam.widthM) - 8.5 - 12.0 * (u * u);
}

export function isInsideDamClearance(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): boolean {
  const dam = getGlacialDamInfo(scenario);
  const zRel = Math.abs(z - dam.z);
  return x >= dam.x - 48 && x <= dam.x + 112 && zRel <= 156;
}

// Organic shoreline normalized radius (< 1.0 is inside lake basin)
export function mountainLakeNormalizedDist(
  x: number,
  z: number,
  scenarioId: ScenarioDefinition['id']
): number {
  const shiftZ = scenarioShiftZ(scenarioId);
  const dx = x - MOUNTAIN_LAKE_CENTER_X;
  const dz = z - (MOUNTAIN_LAKE_CENTER_Z + shiftZ);
  // Natural elongated alpine tarn tucked into central V-valley
  const rotDx = dx * 0.94 + dz * 0.34;
  const rotDz = -dx * 0.34 + dz * 0.94;
  const angle = Math.atan2(rotDz, rotDx);
  const coveWarp =
    1 +
    0.18 * Math.sin(angle * 3.0 + 0.7) +
    0.10 * Math.cos(angle * 5.0 - 1.2) +
    0.07 * Math.sin(angle * 2.0 + 1.8);
  const nx = rotDx / (MOUNTAIN_LAKE_RADIUS_X * coveWarp);
  const nz = rotDz / (MOUNTAIN_LAKE_RADIUS_Z * coveWarp);
  return Math.hypot(nx, nz);
}

// Upper main river water surface elevation: rises smoothly from 0m at SAR valley (-195m)
// up stepped mountain rapids to plunge-pool tailwater (349.5m) at (-1965m), stays at
// tailwater across the downstream stilling basin (-2074..-1965), and meets reservoir (423.5m) at -2080m
export function upperRiverSurfaceY(x: number): number {
  if (x >= -480) return 0;
  if (x <= -2080) return MOUNTAIN_LAKE_SURFACE_Y;
  // Immediate internal hydraulic drop strictly inside dam shell (-2080..-2079);
  // all downstream tailrace coordinates (x >= -2079) sit cleanly at or below DAM_TAILWATER_SURFACE_Y
  if (x < -2079) {
    const tDrop = (x - -2080) / 1.0;
    return MOUNTAIN_LAKE_SURFACE_Y + (DAM_TAILWATER_SURFACE_Y - MOUNTAIN_LAKE_SURFACE_Y) * tDrop;
  }
  if (x >= -1975) {
    const t = smoothstep(-480, -1975, x);
    return DAM_TAILWATER_SURFACE_Y * t;
  }
  return DAM_TAILWATER_SURFACE_Y;
}

export interface TributaryWaypoint {
  x: number;
  z: number;
  y: number;
  halfWidth: number;
}

export interface TributaryStreamDef {
  id: 'north_glacier' | 'west_headwall' | 'south_glacier';
  name: string;
  uzLabel: string;
  feedsInto: 'lake' | 'river';
  waypoints: TributaryWaypoint[];
}

function buildTributaryDefs(scenarioId: ScenarioDefinition['id']): TributaryStreamDef[] {
  const shiftZ = scenarioShiftZ(scenarioId);
  const southJoinX = -1580;
  const southJoinZ = macroRiverCenterZ(southJoinX, scenarioId);
  const southJoinY = upperRiverSurfaceY(southJoinX);

  return [
    {
      id: 'north_glacier',
      name: 'North Glacier Melt Stream',
      uzLabel: "Shimoliy Qor Irmog'i",
      feedsInto: 'lake',
      waypoints: [
        { x: -4950, z: -1820 + shiftZ, y: 2420, halfWidth: 10 },
        { x: -4400, z: -1450 + shiftZ, y: 1680, halfWidth: 13 },
        { x: -3850, z: -1020 + shiftZ, y: 1120, halfWidth: 16 },
        { x: -3350, z: -620 + shiftZ, y: 680, halfWidth: 19 },
        { x: -2940, z: -320 + shiftZ, y: 440, halfWidth: 22 },
        { x: -2720, z: -195 + shiftZ, y: MOUNTAIN_LAKE_SURFACE_Y, halfWidth: 26 },
      ],
    },
    {
      id: 'west_headwall',
      name: 'West Cirque Glacier Stream',
      uzLabel: "G'arbiy Muzlik Irmog'i",
      feedsInto: 'lake',
      waypoints: [
        { x: -6350, z: -40 + shiftZ, y: 2215, halfWidth: 11 },
        { x: -5500, z: 85 + shiftZ, y: 1620, halfWidth: 14 },
        { x: -4650, z: 45 + shiftZ, y: 1150, halfWidth: 17 },
        { x: -3800, z: -45 + shiftZ, y: 720, halfWidth: 20 },
        { x: -3160, z: -90 + shiftZ, y: 460, halfWidth: 24 },
        { x: -2780, z: -115 + shiftZ, y: MOUNTAIN_LAKE_SURFACE_Y, halfWidth: 28 },
      ],
    },
    {
      id: 'south_glacier',
      name: 'South Alpine Snowmelt Tributary',
      uzLabel: "Janubiy Qor Irmog'i",
      feedsInto: 'river',
      waypoints: [
        { x: -4850, z: 1920 + shiftZ, y: 2360, halfWidth: 10 },
        { x: -4200, z: 1560 + shiftZ, y: 1490, halfWidth: 13 },
        { x: -3500, z: 1140 + shiftZ, y: 810, halfWidth: 16 },
        { x: -2750, z: 680 + shiftZ, y: 390, halfWidth: 19 },
        { x: -2060, z: 310 + shiftZ, y: southJoinY + 46, halfWidth: 22 },
        { x: southJoinX, z: southJoinZ, y: southJoinY, halfWidth: 26 },
      ],
    },
  ];
}

export function getTributaryStreams(scenario: ScenarioDefinition): TributaryStreamDef[] {
  return buildTributaryDefs(scenario.id);
}

// Catmull-Rom / dense polyline sampling helper for any tributary
export function sampleTributaryPointAt(
  stream: TributaryStreamDef,
  t01: number
): TributaryWaypoint {
  const pts = stream.waypoints;
  const clamped = clamp01(t01);
  const f = clamped * (pts.length - 1);
  const idx = Math.min(pts.length - 2, Math.floor(f));
  const localT = f - idx;
  const p0 = pts[Math.max(0, idx - 1)];
  const p1 = pts[idx];
  const p2 = pts[idx + 1];
  const p3 = pts[Math.min(pts.length - 1, idx + 2)];

  const s = localT;
  const s2 = s * s;
  const s3 = s2 * s;
  const catmull = (v0: number, v1: number, v2: number, v3: number) =>
    0.5 *
    (2 * v1 +
      (-v0 + v2) * s +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * s2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * s3);

  const x = catmull(p0.x, p1.x, p2.x, p3.x);
  // Subtle natural stream meander tucked inside ravine bottom
  const meanderAmp = 28 * Math.sin(clamped * Math.PI);
  const z = catmull(p0.z, p1.z, p2.z, p3.z) + meanderAmp * Math.sin(clamped * Math.PI * 5.0);
  const y = p1.y + (p2.y - p1.y) * localT;
  const halfWidth = p1.halfWidth + (p2.halfWidth - p1.halfWidth) * localT;
  return { x, z, y, halfWidth };
}

// Precomputed dense segments for ultra-fast closest-distance & carving checks per scenario
interface TributarySegment {
  ax: number;
  az: number;
  ay: number;
  ahw: number;
  bx: number;
  bz: number;
  by: number;
  bhw: number;
  dx: number;
  dz: number;
  lenSq: number;
}

const TRIBUTARY_SEGMENT_CACHE = new Map<ScenarioDefinition['id'], TributarySegment[]>();

function getTributarySegments(scenarioId: ScenarioDefinition['id']): TributarySegment[] {
  const cached = TRIBUTARY_SEGMENT_CACHE.get(scenarioId);
  if (cached) return cached;

  const streams = buildTributaryDefs(scenarioId);
  const segs: TributarySegment[] = [];
  const samplesPerStream = 32;
  for (const stream of streams) {
    let prev = sampleTributaryPointAt(stream, 0);
    for (let i = 1; i <= samplesPerStream; i++) {
      const cur = sampleTributaryPointAt(stream, i / samplesPerStream);
      const dx = cur.x - prev.x;
      const dz = cur.z - prev.z;
      segs.push({
        ax: prev.x,
        az: prev.z,
        ay: prev.y,
        ahw: prev.halfWidth,
        bx: cur.x,
        bz: cur.z,
        by: cur.y,
        bhw: cur.halfWidth,
        dx,
        dz,
        lenSq: dx * dx + dz * dz + 1e-6,
      });
      prev = cur;
    }
  }
  TRIBUTARY_SEGMENT_CACHE.set(scenarioId, segs);
  return segs;
}

export function closestTributarySample(
  x: number,
  z: number,
  scenarioId: ScenarioDefinition['id']
): { dist: number; halfWidth: number; streamY: number } | null {
  if (x > -1200 || x < -7000 || Math.abs(z) > 2500) return null;

  const segs = getTributarySegments(scenarioId);
  let bestDistSq = Infinity;
  let bestT = 0;
  let bestSeg: TributarySegment | null = null;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const t = clamp01(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq);
    const px = s.ax + s.dx * t;
    const pz = s.az + s.dz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = t;
      bestSeg = s;
    }
  }

  if (!bestSeg || bestDistSq > 160 * 160) return null;
  return {
    dist: Math.sqrt(bestDistSq),
    halfWidth: bestSeg.ahw + (bestSeg.bhw - bestSeg.ahw) * bestT,
    streamY: bestSeg.ay + (bestSeg.by - bestSeg.ay) * bestT,
  };
}

// Macro river centerline extending from Lake Outflow (-2100m) through SAR valley to +1200m estuary
export function macroRiverCenterZ(
  x: number,
  scenarioId: ScenarioDefinition['id']
): number {
  const sarBend = riverCenterZ(x, scenarioId);
  if (x >= -115 && x <= 115) return sarBend;
  if (x < -115) {
    const t = smoothstep(-115, -2080, x);
    const shiftZ = scenarioShiftZ(scenarioId);
    const lakeOutletZ = MOUNTAIN_LAKE_CENTER_Z + shiftZ;
    return sarBend * (1 - t) + lakeOutletZ * t;
  }
  const tOut = smoothstep(115, 1150, x);
  return sarBend * (1 - tOut);
}

// Macro river half-width: gorge width from lake outlet, widened SAR corridor, flared delta mouth downstream
export function macroRiverHalfWidth(
  x: number,
  scenario: ScenarioDefinition
): number {
  const base = scenario.riverHalfWidth;
  // Natural meandering width modulation (zero at x=0 so exact riverHalfWidth holds at center)
  const naturalVariability = 5.5 * Math.sin(x * 0.015) + 2.5 * Math.sin(x * 0.038);
  if (x >= -150 && x <= 150) {
    return Math.max(base * 0.80, base + naturalVariability);
  }
  if (x < -150) {
    const upstreamT = smoothstep(-150, -1150, x);
    const gorgePinch = smoothstep(-1650, -2060, x);
    const valleyTarget = base * (1 - 0.56 * upstreamT) + naturalVariability * (1 - 0.72 * upstreamT);
    return valleyTarget * (1 - gorgePinch * 0.25) + 15.0 * gorgePinch * 0.25;
  }
  const estuaryT = smoothstep(150, 1150, x);
  return base + estuaryT * estuaryT * 840 + naturalVariability * 1.4;
}

export interface CoastalIslandInfo {
  id: string;
  name: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  peakY: number;
}

export function getCoastalIslands(_scenarioId: ScenarioDefinition['id']): CoastalIslandInfo[] {
  return [
    {
      id: 'main_orol',
      name: 'Markaziy Orol',
      x: 1680,
      z: 820,
      rx: 340,
      rz: 290,
      peakY: 185,
    },
    {
      id: 'north_islet',
      name: 'Shimoliy Qoyali Orol',
      x: 1520,
      z: -780,
      rx: 185,
      rz: 165,
      peakY: 96,
    },
  ];
}

// Coastline X-coordinate along Z (headlands flanking the wide river mouth estuary)
export function macroCoastlineX(
  z: number,
  scenarioId: ScenarioDefinition['id']
): number {
  const seedShift =
    scenarioId === 'mountain_flash'
      ? 110
      : scenarioId === 'urban_flood'
        ? -60
        : scenarioId === 'coastal_island_surge'
          ? 40
          : 0;
  const raw =
    760 +
    seedShift +
    150 * Math.sin(z * 0.0028 + 0.4) +
    80 * Math.cos(z * 0.0064) -
    0.045 * Math.min(4800, Math.abs(z));
  return Math.max(420, raw);
}

// Organic island perimeter normalized radius (0 at core center, ~1.0 at natural shoreline, >1.0 open ocean).
// Encloses the twin alpine massifs, 3 tributaries, glacial lake, dam, valley towns, wetland, and east beaches.
export function macroIslandNormalizedDist(
  x: number,
  z: number,
  scenarioId: ScenarioDefinition['id']
): number {
  const seedShift =
    scenarioId === 'mountain_flash'
      ? 0.4
      : scenarioId === 'urban_flood'
        ? 1.1
        : scenarioId === 'coastal_island_surge'
          ? 2.0
          : 0;
  const cx = -3600;
  const cz = scenarioShiftZ(scenarioId) * 0.5;
  const dx = x - cx;
  const dz = z - cz;
  // Slightly wider eastward (+X) so east coastline, estuary, and coastal resort remain governed by macroCoastlineX
  const rx = dx >= 0 ? 6000 : 4800;
  const rz = 5100;
  const angle = Math.atan2(dz, dx);
  const coastWarp =
    1.0 +
    0.055 * Math.sin(angle * 3.0 + 0.5 + seedShift) +
    0.036 * Math.cos(angle * 5.0 - 0.9 + seedShift * 0.7) +
    0.02 * Math.sin(angle * 7.0 + 1.4 - seedShift * 0.4);
  return Math.hypot(dx / (rx * coastWarp), dz / (rz * coastWarp));
}

export interface RiverConfluencePoint {
  x: number;
  z: number;
  y: number;
  coastX: number;
  estuaryBlendStartX: number;
  estuaryBlendEndX: number;
  estuaryHalfWidthM: number;
  label: string;
}

export function getRiverConfluencePoint(
  scenario: ScenarioDefinition
): RiverConfluencePoint {
  const zGuess = macroRiverCenterZ(760, scenario.id);
  const coastX = macroCoastlineX(zGuess, scenario.id);
  const z = macroRiverCenterZ(coastX, scenario.id);
  const hw = macroRiverHalfWidth(coastX, scenario);
  return {
    x: Math.round(coastX),
    z: Number(z.toFixed(1)),
    y: 0,
    coastX: Math.round(coastX),
    estuaryBlendStartX: Math.round(coastX - 280),
    estuaryBlendEndX: Math.round(coastX + 80),
    estuaryHalfWidthM: Math.round(hw),
    label: "Daryo–Dengiz Qo'shilishi",
  };
}

export interface RiverSidePondDef {
  id: string;
  name: string;
  uzName: string;
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  waterY: number;
  depth: number;
}

// River-side edge ponds removed cleanly so the widened main river channel flows unimpeded
export function getRiverSidePonds(_scenarioId?: ScenarioDefinition['id']): RiverSidePondDef[] {
  return [];
}

export function getRiverSidePondAt(
  _x: number,
  _z: number,
  _scenarioId?: ScenarioDefinition['id']
): { pond: RiverSidePondDef; normDist: number } | null {
  return null;
}

// Fast lookup used by vegetation & map overlays to identify whether (x,z) sits inside Lake, Tributary, River, or Ocean
export function sampleHydrologyWaterAt(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): { kind: 'lake' | 'tributary' | 'river' | 'ocean' | 'pond' | null; surfaceY: number } {
  const lakeDist = mountainLakeNormalizedDist(x, z, scenario.id);
  if (lakeDist <= 1.15) {
    return { kind: 'lake', surfaceY: MOUNTAIN_LAKE_SURFACE_Y };
  }

  // Reservoir embayment strictly behind the dam wall and inside carved canyon cliffs
  const dam = getGlacialDamInfo(scenario);
  const damZRel = z - dam.z;
  const damStopX = damReservoirUpstreamStopX(damZRel, dam);
  if (
    x >= -2460 &&
    x <= damStopX &&
    Math.abs(damZRel) <= 155 &&
    macroTerrainHeightAt(x, z, scenario) <= MOUNTAIN_LAKE_SURFACE_Y + 0.6
  ) {
    return { kind: 'lake', surfaceY: MOUNTAIN_LAKE_SURFACE_Y };
  }

  const trib = closestTributarySample(x, z, scenario.id);
  if (trib && trib.dist <= trib.halfWidth * 1.25) {
    return { kind: 'tributary', surfaceY: trib.streamY };
  }

  const czCoord = macroRiverCenterZ(x, scenario.id);
  const hw = macroRiverHalfWidth(x, scenario);
  if (x >= dam.x + 2 && x <= 1120 && Math.abs(z - czCoord) <= hw * 1.25) {
    return { kind: 'river', surfaceY: upperRiverSurfaceY(x) };
  }

  const coastX = macroCoastlineX(z, scenario.id);
  if (x > coastX + 10) {
    // Offshore islands rising above sea level are dry land, not navigable ocean
    if (macroTerrainHeightAt(x, z, scenario) >= 0.05) {
      return { kind: null, surfaceY: 0 };
    }
    return { kind: 'ocean', surfaceY: 0 };
  }

  // Surrounding 360-degree ocean beyond the organic island perimeter
  if (macroIslandNormalizedDist(x, z, scenario.id) >= 0.88) {
    if (macroTerrainHeightAt(x, z, scenario) < 0.05) {
      return { kind: 'ocean', surfaceY: 0 };
    }
  }

  return { kind: null, surfaceY: 0 };
}

// Cusp-free multi-scale massif envelope with natural radiating ridges (no polar atan2 knife slits)
function sculptedMassifEnvelope(
  wx: number,
  wz: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  rotRad: number,
  seed: number
): number {
  const dx = wx - cx;
  const dz = wz - cz;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const lx = dx * cosR - dz * sinR;
  const lz = dx * sinR + dz * cosR;
  const normR = Math.hypot(lx / rx, lz / rz);
  if (normR >= 2.25) return 0;

  // Smooth regularized directional spur vectors (zero atan2 singularities or |sin| vertical slits)
  const safeR = Math.hypot(dx, dz) + 280;
  const ux = dx / safeR;
  const uz = dz / safeR;
  const dirSpurA = Math.sin((ux * 3.1 - uz * 2.3) * 2.6 + seed * 0.21);
  const dirSpurB = Math.cos((ux * 2.0 + uz * 3.5) * 3.2 - seed * 0.37);
  const dirSpurC = Math.sin((ux * 4.4 + uz * 1.6) * 4.1 + seed * 0.53);
  const directionalRidges = 0.5 + 0.28 * dirSpurA + 0.18 * dirSpurB + 0.12 * dirSpurC;

  const midBand = smoothstep(0.06, 0.36, normR) * (1 - smoothstep(0.88, 1.95, normR));
  const coreDome = Math.exp(-normR * normR * 1.42);
  const apron = Math.exp(-normR * normR * 0.46) * 0.40;

  const ridgeGain = 1 + midBand * (directionalRidges - 0.44) * 0.46;
  return clamp01((coreDome * 0.78 + apron) * ridgeGain);
}

// Smooth minimum prevents sharp geometric creases where valley meets mountain slope
function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Full 10x+ Macro Terrain Elevation (m):
// - Sculpted Twin-Peak Alpine Massifs (North ~4200m + South ~3550m) linked by continuous saddle
// - Multi-scale domain-warped ridged ridges & craggy hydraulic gullies descending to green foothills
// - Natural V-shaped central valley (zero artificial flat trenches, vertical slits, or zebra stripes)
// - Center ([-95..+95]): Exact SAR floodplain groundHeightAt() continuity
// - East (+X): Green coastal plain -> sandy beach shoreline -> Ocean shelf (-38m)
export function macroTerrainHeightAt(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): number {
  const sarY = groundHeightAt(x, z, scenario);
  const sarBlendX = 1 - smoothstep(92, 165, Math.abs(x));
  const sarBlendZ = 1 - smoothstep(96, 172, Math.abs(z - riverCenterZ(x, scenario.id)));
  const sarWeight = sarBlendX * sarBlendZ;

  if (sarWeight >= 0.999) {
    return sarY;
  }

  const seed =
    scenario.id === 'mountain_flash'
      ? 31.4
      : scenario.id === 'urban_flood'
        ? 17.2
        : scenario.id === 'coastal_island_surge'
          ? 42.6
          : 7.8;

  const cz = macroRiverCenterZ(x, scenario.id);
  const halfW = macroRiverHalfWidth(x, scenario);
  const distFromCenter = Math.abs(z - cz);
  const bankDist = Math.max(0, distFromCenter - halfW);

  // Domain-warped coordinates break up lattice regularity into natural tectonic folds
  const warpN1 = valueNoise2D(x * 0.00028, z * 0.00028, seed + 3.1) - 0.5;
  const warpN2 = valueNoise2D(x * 0.00028 + 11.4, z * 0.00028 - 7.8, seed + 9.4) - 0.5;
  const warpFine = valueNoise2D(x * 0.0012, z * 0.0012, seed + 21.7) - 0.5;
  const wx = x + warpN1 * 980 + warpFine * 210;
  const wz = z + warpN2 * 980 + warpFine * 210;

  // Multi-scale ridged alpine relief + rotated crag detail
  const ridged = ridgedAlpineFbm(wx, wz, seed);
  const fineRidged = ridgedAlpineFbm(wx * 2.15 + 320, wz * 2.15 - 190, seed + 13.7);
  const rotX = wx * 0.8 - wz * 0.6;
  const rotZ = wx * 0.6 + wz * 0.8;
  const cragRidged = ridgedAlpineFbm(rotX * 3.4 + 710, rotZ * 3.4 - 430, seed + 29.5);
  const broadNoise = valueNoise2D(x * 0.00035, z * 0.00035, seed + 5.1);

  // Twin dominant coastal alpine massifs + connecting alpine saddle ridge
  const shiftZ = scenarioShiftZ(scenario.id);
  const northMassif = sculptedMassifEnvelope(
    wx,
    wz,
    -5150,
    -2450 + shiftZ,
    2650,
    2150,
    0.28,
    seed
  );
  const southMassif = sculptedMassifEnvelope(
    wx,
    wz,
    -4850,
    2350 + shiftZ,
    2700,
    2200,
    -0.34,
    seed + 5.0
  );
  const saddlePass = Math.exp(
    -((wx + 6350) ** 2 / (2300 ** 2) + (wz - shiftZ) ** 2 / (2500 ** 2))
  );
  const foothillNorth = Math.exp(
    -((wx + 2450) ** 2 / (2350 ** 2) + (wz + 2550) ** 2 / (2250 ** 2))
  );
  const foothillSouth = Math.exp(
    -((wx + 2350) ** 2 / (2350 ** 2) + (wz - 2600) ** 2 / (2250 ** 2))
  );

  // North peak dominates (~4,250-4,400m); South peak stands slightly broader (~3,650m)
  const alpineTarget = scenario.maxPeakElevationM;
  const rawNorthH =
    alpineTarget * 1.04 * northMassif * (0.50 + 0.36 * ridged + 0.16 * fineRidged + 0.08 * cragRidged);
  const rawSouthH =
    alpineTarget * 0.88 * southMassif * (0.50 + 0.36 * ridged + 0.16 * fineRidged + 0.08 * cragRidged);
  const rawSaddleH = alpineTarget * 0.78 * saddlePass * (0.68 + 0.28 * ridged + 0.08 * fineRidged);
  const foothillH =
    (scenario.id === 'mountain_flash' ? 920 : 690) *
    Math.max(foothillNorth, foothillSouth) *
    (0.42 + 0.42 * fineRidged + 0.18 * cragRidged);

  // Smooth geological union across peaks + saddle
  const kSoft = 340;
  const m1 = Math.max(rawNorthH, rawSouthH);
  const peakUnion =
    m1 + kSoft * Math.log(Math.exp((rawNorthH - m1) / kSoft) + Math.exp((rawSouthH - m1) / kSoft));
  const m2 = Math.max(peakUnion, rawSaddleH);
  let mountainHeight =
    m2 + kSoft * Math.log(Math.exp((peakUnion - m2) / kSoft) + Math.exp((rawSaddleH - m2) / kSoft));
  mountainHeight = Math.max(mountainHeight, foothillH) + (cragRidged - 0.35) * 165 * clamp01(mountainHeight / 900);

  // Gentle rolling coastal-plain relief near foothills (East of x = -2200)
  const coastalFoothillTaper = smoothstep(550, -2200, x);
  mountainHeight *= 0.12 + 0.88 * coastalFoothillTaper;
  mountainHeight += broadNoise * 130 * smoothstep(450, -2400, x);

  // Open scenic V-shaped Central Valley cutting smoothly between the twin peaks (zero slot trench)
  const smoothBankDist = Math.hypot(bankDist, 240) - 240;
  const valleyBaseY =
    smoothstep(-480, -2080, x) * 348.0 +
    smoothstep(-2400, -6450, x) * 2120;
  const vSlopeFactor = 0.28 + 0.14 * ridged + 0.08 * smoothstep(-1200, -5200, x);
  const vValleyWallY =
    valleyBaseY + smoothBankDist * vSlopeFactor + Math.pow(smoothBankDist * 0.001, 1.35) * 180;
  const valleyInfluenceWidth = 1480 + smoothstep(-2800, 400, x) * 650;
  const valleyBlend = Math.exp(-Math.pow(bankDist / valleyInfluenceWidth, 1.45));
  const coastalFlatness = smoothstep(450, -1350, x);

  const lowMeadow =
    0.55 +
    Math.min(24, bankDist * 0.024) +
    2.4 * valueNoise2D(x * 0.011, z * 0.011, seed + 2.3) +
    0.8 * valueNoise2D(x * 0.04, z * 0.04, seed + 6.7);

  const carvedProfile = Math.max(0, smoothMin(mountainHeight, vValleyWallY, 460));
  const sculptedMountain = Math.max(0, mountainHeight * (1 - valleyBlend * 0.78) + carvedProfile * (valleyBlend * 0.78));
  let landY = lowMeadow + (sculptedMountain - lowMeadow) * (0.22 + 0.78 * coastalFlatness);

  // Keep SAR valley mouth low & welcoming East of -220m
  if (x > -240) {
    const eastPlainMix = smoothstep(-240, 260, x) * (1 - smoothstep(650, 2400, bankDist));
    landY = landY * (1 - eastPlainMix * 0.82) + (lowMeadow + bankDist * 0.065) * (eastPlainMix * 0.82);
  }

  // 1) Carve the Alpine Glacial Lake basin (Muzlik Ko'li) cleanly below MOUNTAIN_LAKE_SURFACE_Y
  //    and raise a solid rocky rim wall around its flanks so doubled reservoir heights (470..525m) stay contained
  const damPre = getGlacialDamInfo(scenario);
  const lakeDist = mountainLakeNormalizedDist(x, z, scenario.id);
  if (lakeDist < 1.55) {
    const basinShore = 1 - smoothstep(0.92, 1.48, lakeDist);
    const lakeBedY =
      lakeDist < 1.0
        ? MOUNTAIN_LAKE_SURFACE_Y - 28 * (1 - lakeDist * lakeDist * 0.88) - 2.0
        : Math.max(
            MOUNTAIN_LAKE_SURFACE_Y + (lakeDist - 1.0) * 140.0,
            damPre.crestY + 26.0 * smoothstep(1.02, 1.32, lakeDist)
          );
    if (lakeDist < 1.0) {
      landY = landY * (1 - basinShore) + Math.min(landY, lakeBedY) * basinShore;
    } else {
      const rimMask = smoothstep(0.98, 1.18, lakeDist) * (1 - smoothstep(1.36, 1.55, lakeDist));
      landY = Math.max(landY, landY * (1 - rimMask) + lakeBedY * rimMask);
    }
  }

  // 2) Narrow gully incision for the 3 Snowmelt Tributaries
  const trib = closestTributarySample(x, z, scenario.id);
  if (trib && trib.dist < 145) {
    const carveW = trib.halfWidth * 1.25;
    const innerChannel = 1 - smoothstep(carveW * 0.72, carveW * 1.65, trib.dist);
    const gullyShoulder = 1 - smoothstep(carveW * 1.4, 145, trib.dist);
    const norm = Math.min(1, trib.dist / (carveW * 1.45));
    const streamBedY = trib.streamY - 6.5 * (1 - norm * norm) - 1.5;
    const gullySideY = trib.streamY + Math.max(0, trib.dist - carveW) * 0.68;
    landY = landY * (1 - gullyShoulder * 0.78) + Math.min(landY, gullySideY) * (gullyShoulder * 0.78);
    landY = landY * (1 - innerChannel) + Math.min(landY, streamBedY) * innerChannel;
  }

  // 2.5) Carve Authentic Tight V/U-Shaped Dam Canyon Gorge:
  //      - Narrow rocky gorge walls pinch directly onto both dam flanks so zero gap exists
  //      - Central bedrock channel (|zRel| <= 40m) exposes bottom outlet & continuous tailrace river
  //      - Upstream canyon opens smoothly from dam wall into Muzlik Ko'li below MOUNTAIN_LAKE_SURFACE_Y
  const dam = getGlacialDamInfo(scenario);
  if (x >= dam.x - 420 && x <= dam.x + 260) {
    const zRel = z - dam.z;
    const absZ = Math.abs(zRel);
    const archX = dam.x + damArchOffsetAt(zRel, dam.widthM);
    const relArchX = x - archX; // < 0 upstream, > 0 downstream

    const upstreamFlare = smoothstep(6, -280, relArchX);
    const downstreamPinch = smoothstep(18, 95, relArchX);
    const canyonFloorHalfW = 34 + upstreamFlare * 86 - downstreamPinch * 14;
    const canyonWallTopHalfW = 98 + upstreamFlare * 86 - downstreamPinch * 14;
    const wallSlopeT = smoothstep(canyonFloorHalfW, canyonWallTopHalfW, absZ);

    let targetGorgeFloorY: number;
    if (relArchX < -12) {
      // Upstream flooded reservoir floor rising toward Muzlik Ko'li bed
      const backLakeT = smoothstep(-24, -300, relArchX);
      targetGorgeFloorY = 348.0 + backLakeT * 32.0;
    } else if (relArchX <= 22) {
      // Dam bedrock foundation across central gorge; flanks climb tightly up rock canyon walls
      targetGorgeFloorY = dam.baseBedY + 1.8;
    } else {
      // Deep carved granite tailrace scour basin cleanly beneath DAM_TAILWATER_SURFACE_Y (349.5m)
      const tailRiseT = smoothstep(dam.x + 95, dam.x + 170, x);
      targetGorgeFloorY = 342.4 + tailRiseT * 2.8;
    }

    const rockLedge =
      (6.5 * Math.sin(absZ * 0.14 + x * 0.022) + 4.5 * Math.cos(absZ * 0.27 - x * 0.03)) *
      wallSlopeT *
      (1 - wallSlopeT) *
      2.8;
    const rimCrestTargetY = dam.crestY + 34.0 + Math.max(0, absZ - canyonWallTopHalfW) * 1.05;
    const canyonWallY =
      targetGorgeFloorY +
      Math.pow(wallSlopeT, 0.96) * (rimCrestTargetY - targetGorgeFloorY) +
      rockLedge;
    const canyonProfileY =
      absZ <= canyonWallTopHalfW ? canyonWallY : Math.max(canyonWallY, landY);

    const axialWeight =
      smoothstep(dam.x - 420, dam.x - 240, x) *
      (1 - smoothstep(dam.x + 155, dam.x + 255, x));
    const lateralWeight = 1 - smoothstep(canyonWallTopHalfW - 4, canyonWallTopHalfW + 64, absZ);
    const carveMask = axialWeight * lateralWeight;
    if (carveMask > 0.001) {
      landY = landY * (1 - carveMask) + canyonProfileY * carveMask;
    }
  }

  // 3) Carve Continuous Main River Channel directly from Dam Bottom Outlet (-2078m) through SAR valley past Coastline
  const estuaryDepthGain = smoothstep(180, 1200, x) * 14.5;
  const maxBedDepth = 3.2 + estuaryDepthGain;
  const upstreamRiverSurf = upperRiverSurfaceY(x);
  const gorgeFade = x < -2020 ? smoothstep(-2080, -2035, x) : 1.0;

  const channelMask = (1 - smoothstep(halfW * 0.84, halfW * 1.06, distFromCenter)) * gorgeFade;
  if (channelMask > 0.001 && x < 1450) {
    const norm = Math.min(1, distFromCenter / halfW);
    const bankProfile = Math.max(0, 1 - norm * norm);
    const extraGorgeDepth = x < -480 ? 2.4 * smoothstep(-480, -900, x) : 0;
    const poolRiffleVar = 1.1 * Math.sin(x * 0.025 + z * 0.038) + 0.6 * Math.cos(x * 0.07);
    const channelBedY =
      upstreamRiverSurf -
      (maxBedDepth + extraGorgeDepth + poolRiffleVar * bankProfile) * bankProfile +
      (norm >= 1 ? 0.25 : 0);
    const channelFadeOut = 1 - smoothstep(1050, 1450, x);
    const m = channelMask * channelFadeOut;
    landY = landY * (1 - m) + channelBedY * m;
  }

  // 4) Coastal plain -> sandy beach -> ocean continental shelf descent (+X)
  const coastX = macroCoastlineX(z, scenario.id);
  const coastalDrop = smoothstep(coastX - 240, coastX + 760, x);
  const shelfDepth = -4.2 - 34 * smoothstep(coastX + 40, coastX + 1700, x) - 3.2 * ridged;

  const coastalDune =
    Math.sin(smoothstep(coastX - 360, coastX, x) * Math.PI) * (4.2 + 6.5 * broadNoise);
  const coastLandBlend = smoothstep(coastX - 340, coastX - 60, x) * (1 - channelMask);
  landY = landY * (1 - coastLandBlend) + (lowMeadow * 0.25 + coastalDune) * coastLandBlend;

  let macroY = landY * (1 - coastalDrop) + shelfDepth * coastalDrop;

  // 4.5) Sculpt organic 360-degree island perimeter so outer rectangular terrain flanks sink naturally into open ocean
  const islandNormR = macroIslandNormalizedDist(x, z, scenario.id);
  const islandOuterDrop = smoothstep(0.90, 1.10, islandNormR);
  if (islandOuterDrop > 0) {
    const islandShelfY = -4.2 - 34 * smoothstep(0.98, 1.22, islandNormR) - 3.2 * ridged;
    macroY = macroY * (1 - islandOuterDrop) + Math.min(macroY, islandShelfY) * islandOuterDrop;
  }

  // 5) Offshore Coastal Islands rising out of the ocean continental shelf
  if (x > 960 && x < 2350) {
    const islands = getCoastalIslands(scenario.id);
    for (const isl of islands) {
      const idx = x - isl.x;
      const idz = z - isl.z;
      const angle = Math.atan2(idz, idx);
      const coastWarp =
        1.0 +
        0.14 * Math.sin(angle * 3.0 + 0.6) +
        0.08 * Math.cos(angle * 5.0 - 1.1);
      const normR = Math.hypot(idx / (isl.rx * coastWarp), idz / (isl.rz * coastWarp));
      if (normR < 1.65) {
        const islandProfile = 1 - smoothstep(0.05, 1.38, normR);
        const ridgeDetail = 0.78 + 0.28 * ridged + 0.14 * fineRidged;
        const islandH = shelfDepth + (isl.peakY - shelfDepth) * Math.pow(islandProfile, 1.35) * ridgeDetail;
        const blendMask = 1 - smoothstep(1.15, 1.62, normR);
        macroY = Math.max(macroY, macroY * (1 - blendMask) + islandH * blendMask);
      }
    }
  }

  // Blend smoothly into exact SAR groundHeightAt inside the rescue corridor
  return sarWeight > 0 ? sarY * sarWeight + macroY * (1 - sarWeight) : macroY;
}

// ============================================================================
// Synchronized Stretched Macro Terrain Grid & Exact Barycentric Triangle Sampler
// Guarantees 3D terrain mesh vertices and tree/rock ground heights match 1:1
// ============================================================================
export const MACRO_TERRAIN_SEG_X = 440;
export const MACRO_TERRAIN_SEG_Z = 340;

export const TOWN_TERRACE_COL_XS = [-430, -290, -150, -10, 130, 270, 410] as const;
export const TOWN_TERRACE_ROW_OFFSETS = [340, 430, 520, 610, 700, 790] as const;
export const SOIL_BELOW_ASPHALT_M = 0.15;

export interface TownBlockTerrace {
  id: string;
  district: 'north_town' | 'south_town';
  cx: number;
  rz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  /** Optional non-rectangular polygonal footprint in world XZ */
  polygonVertices?: Vec2[];
  /** Exact flat finished concrete/asphalt grade Y (soil sits at gradeY - SOIL_BELOW_ASPHALT_M) */
  gradeY: number;
}

export interface TownTerracePlan {
  north: TownBlockTerrace[];
  south: TownBlockTerrace[];
  northFlatY: number;
  southFlatY: number;
  /** Node heights at the 7x6 intersections (uniform flat district elevation) */
  northNodeY: number[][];
  southNodeY: number[][];
  czMid: number;
  northRowZs: number[];
  southRowZs: number[];
  northEnvelope: Vec2[];
  southEnvelope: Vec2[];
}

const TOWN_TERRACE_CACHE = new Map<ScenarioDefinition['id'], TownTerracePlan>();

function buildDenseAxis(
  minVal: number,
  maxVal: number,
  segments: number,
  densityFn: (v: number) => number
): Float32Array {
  const fineSteps = 4096;
  const cumulative = new Float64Array(fineSteps + 1);
  const dv = (maxVal - minVal) / fineSteps;
  for (let i = 1; i <= fineSteps; i++) {
    const vMid = minVal + (i - 0.5) * dv;
    cumulative[i] = cumulative[i - 1] + densityFn(vMid) * dv;
  }
  const totalMass = cumulative[fineSteps];
  const out = new Float32Array(segments + 1);
  out[0] = minVal;
  let fineIdx = 0;
  for (let s = 1; s < segments; s++) {
    const targetMass = (s / segments) * totalMass;
    while (fineIdx < fineSteps - 1 && cumulative[fineIdx + 1] < targetMass) {
      fineIdx++;
    }
    const m0 = cumulative[fineIdx];
    const m1 = cumulative[fineIdx + 1];
    const frac = m1 > m0 ? (targetMass - m0) / (m1 - m0) : 0;
    out[s] = minVal + (fineIdx + frac) * dv;
  }
  out[segments] = maxVal;
  return out;
}

export const MACRO_TERRAIN_XS: Float32Array = buildDenseAxis(
  -9600,
  3800,
  MACRO_TERRAIN_SEG_X,
  (x) =>
    1.0 +
    18.0 * Math.exp(-(x * x) / (155 * 155)) +
    16.0 * Math.exp(-((x + 2045) * (x + 2045)) / (190 * 190)) +
    5.5 * Math.exp(-((x + 20) * (x + 20)) / (520 * 520)) +
    4.2 * Math.exp(-((x - 760) * (x - 760)) / (440 * 440))
);

export const MACRO_TERRAIN_ZS: Float32Array = buildDenseAxis(
  -10500,
  10500,
  MACRO_TERRAIN_SEG_Z,
  (z) =>
    1.0 +
    15.0 * Math.exp(-(z * z) / (125 * 125)) +
    10.0 * Math.exp(-((z + 120) * (z + 120)) / (240 * 240)) +
    6.2 * Math.exp(-((z + 565) * (z + 565)) / (300 * 300)) +
    6.2 * Math.exp(-((z - 565) * (z - 565)) / (300 * 300))
);

export function isPointInPolygonXZ(x: number, z: number, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistanceToPolygonEdges(x: number, z: number, poly: readonly Vec2[]): number {
  let minDistSq = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j].x;
    const az = poly[j].z;
    const bx = poly[i].x;
    const bz = poly[i].z;
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let dSq: number;
    if (lenSq < 1e-6) {
      dSq = (x - ax) * (x - ax) + (z - az) * (z - az);
    } else {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lenSq));
      const qx = ax + dx * t;
      const qz = az + dz * t;
      dSq = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    }
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return Math.sqrt(minDistSq);
}

export function getTownTerracePlan(scenario: ScenarioDefinition): TownTerracePlan {
  const cached = TOWN_TERRACE_CACHE.get(scenario.id);
  if (cached) return cached;

  const czMid = macroRiverCenterZ(0, scenario.id);
  const northRowZs = TOWN_TERRACE_ROW_OFFSETS.map((off) => czMid - off);
  const southRowZs = TOWN_TERRACE_ROW_OFFSETS.map((off) => czMid + off);

  // Asymmetric organic polygonal plateau footprints (non-rectangular city silhouettes)
  // Sized with ~28m flat embankment shoulder outside every polygonal block & outer ring boulevard
  const northEnvelope: Vec2[] = [
    { x: -468, z: northRowZs[0] + 32 },
    { x: -468, z: northRowZs[3] + 18 },
    { x: -460, z: northRowZs[3] - 76 },
    { x: -392, z: northRowZs[4] - 28 },
    { x: -350, z: northRowZs[4] - 48 },
    { x: -292, z: northRowZs[5] - 42 },
    { x: 264, z: northRowZs[5] - 42 },
    { x: 312, z: northRowZs[4] - 26 },
    { x: 444, z: northRowZs[3] + 16 },
    { x: 448, z: northRowZs[0] + 32 },
    { x: 140, z: northRowZs[0] + 34 },
    { x: -290, z: northRowZs[0] + 32 },
  ];

  const southEnvelope: Vec2[] = [
    { x: -468, z: southRowZs[0] - 32 },
    { x: -290, z: southRowZs[0] - 32 },
    { x: 135, z: southRowZs[0] - 34 },
    { x: 448, z: southRowZs[0] - 32 },
    { x: 448, z: southRowZs[3] - 12 },
    { x: 438, z: southRowZs[3] + 24 },
    { x: 372, z: southRowZs[4] + 20 },
    { x: 312, z: southRowZs[4] + 28 },
    { x: 264, z: southRowZs[5] + 36 },
    { x: -292, z: southRowZs[5] + 36 },
    { x: -332, z: southRowZs[4] + 26 },
    { x: -454, z: southRowZs[2] + 28 },
    { x: -468, z: southRowZs[2] - 12 },
  ];

  // Each city district sits on its own perfectly horizontal flat plateau (mean foothill elevation, min 18m)
  const computeDistrictFlatY = (rowZs: number[]): number => {
    let sum = 0;
    let count = 0;
    for (let r = 0; r < rowZs.length; r++) {
      for (let c = 0; c < TOWN_TERRACE_COL_XS.length; c++) {
        sum += Math.max(2.0, macroTerrainHeightAt(TOWN_TERRACE_COL_XS[c], rowZs[r], scenario));
        count++;
      }
    }
    const avg = count > 0 ? sum / count : 18.0;
    return Math.max(18.0, Math.round(avg * 10) / 10);
  };

  const northFlatY = computeDistrictFlatY(northRowZs);
  const southFlatY = computeDistrictFlatY(southRowZs);

  const northNodeY = northRowZs.map(() => TOWN_TERRACE_COL_XS.map(() => northFlatY));
  const southNodeY = southRowZs.map(() => TOWN_TERRACE_COL_XS.map(() => southFlatY));

  const buildPolygonalBlockVerts = (
    district: 'north_town' | 'south_town',
    cx: number,
    rz: number,
    x0: number,
    x1: number,
    minZ: number,
    maxZ: number
  ): Vec2[] => {
    const lx0 = x0 + 6.8;
    const lx1 = x1 - 6.8;
    const lz0 = minZ + 6.8;
    const lz1 = maxZ - 6.8;
    const inset = 22;

    if (district === 'north_town') {
      // North Town chamfered polygonal perimeter blocks hugging curved outer ring boulevard
      if (cx === 0 && rz === 3) {
        return [
          { x: lx0, z: lz1 },
          { x: lx1, z: lz1 },
          { x: lx1, z: lz0 },
          { x: lx0 + 48, z: lz0 + 18 },
          { x: lx0, z: lz0 + 38 },
        ];
      }
      if (cx === 1 && rz === 4) {
        return [
          { x: lx0 + 18, z: lz1 },
          { x: lx1, z: lz1 },
          { x: lx1, z: lz0 },
          { x: lx0 + 42, z: lz0 + 12 },
        ];
      }
      if (cx === 4 && rz === 4) {
        return [
          { x: lx0, z: lz1 },
          { x: lx1 - 18, z: lz1 },
          { x: lx1 - 44, z: lz0 + 14 },
          { x: lx0, z: lz0 },
        ];
      }
      if (cx === 5 && rz === 2) {
        return [
          { x: lx0, z: lz1 },
          { x: lx1, z: lz1 },
          { x: lx1 - 24, z: lz0 + 22 },
          { x: lx0, z: lz0 },
        ];
      }
      if ((cx === 0 && rz === 0) || (cx === 5 && rz === 0)) {
        return [
          { x: lx0 + (cx === 0 ? 18 : 0), z: lz1 },
          { x: lx1 - (cx === 5 ? 18 : 0), z: lz1 },
          { x: lx1, z: lz1 - 24 },
          { x: lx1, z: lz0 },
          { x: lx0, z: lz0 },
          { x: lx0, z: lz1 - 24 },
        ];
      }
    } else {
      // South Town asymmetric polygonal perimeter blocks
      if (cx === 0 && rz === 2) {
        return [
          { x: lx0, z: lz0 },
          { x: lx1, z: lz0 },
          { x: lx1, z: lz1 },
          { x: lx0 + 44, z: lz1 - 18 },
        ];
      }
      if (cx === 1 && rz === 4) {
        return [
          { x: lx0 + 24, z: lz0 },
          { x: lx1, z: lz0 },
          { x: lx1, z: lz1 },
          { x: lx0 + 46, z: lz1 - 12 },
        ];
      }
      if (cx === 5 && rz === 3) {
        return [
          { x: lx0, z: lz0 },
          { x: lx1 - 16, z: lz0 },
          { x: lx1 - 46, z: lz1 - 18 },
          { x: lx0, z: lz1 },
        ];
      }
      if (cx === 4 && rz === 4) {
        return [
          { x: lx0, z: lz0 },
          { x: lx1 - 20, z: lz0 },
          { x: lx1 - 44, z: lz1 - 16 },
          { x: lx0, z: lz1 },
        ];
      }
    }

    // Chamfer central plaza/park corners so blocks aren't harsh sharp boxes
    if ((cx === 2 && rz === 0) || (cx === 3 && rz === 2)) {
      return [
        { x: lx0 + inset, z: lz0 },
        { x: lx1 - inset, z: lz0 },
        { x: lx1, z: lz0 + inset },
        { x: lx1, z: lz1 - inset },
        { x: lx1 - inset, z: lz1 },
        { x: lx0 + inset, z: lz1 },
        { x: lx0, z: lz1 - inset },
        { x: lx0, z: lz0 + inset },
      ];
    }

    return [
      { x: lx0, z: lz0 },
      { x: lx1, z: lz0 },
      { x: lx1, z: lz1 },
      { x: lx0, z: lz1 },
    ];
  };

  const buildBlocks = (
    district: 'north_town' | 'south_town',
    rowZs: number[],
    flatY: number
  ): TownBlockTerrace[] => {
    const blocks: TownBlockTerrace[] = [];
    for (let cx = 0; cx < TOWN_TERRACE_COL_XS.length - 1; cx++) {
      const x0 = TOWN_TERRACE_COL_XS[cx];
      const x1 = TOWN_TERRACE_COL_XS[cx + 1];
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        // Omit outer corners asymmetrically for organic non-rectangular city silhouette
        if (district === 'north_town') {
          if ((cx === 0 && rz === 4) || (cx === 5 && rz === 4) || (cx === 5 && rz === 3)) {
            continue;
          }
        } else {
          if ((cx === 0 && rz === 4) || (cx === 0 && rz === 3) || (cx === 5 && rz === 4)) {
            continue;
          }
        }

        const zA = rowZs[rz];
        const zB = rowZs[rz + 1];
        const minZ = Math.min(zA, zB);
        const maxZ = Math.max(zA, zB);
        const polygonVertices = buildPolygonalBlockVerts(district, cx, rz, x0, x1, minZ, maxZ);
        blocks.push({
          id: `terrace-${district}-${cx}-${rz}`,
          district,
          cx,
          rz,
          minX: x0,
          maxX: x1,
          minZ,
          maxZ,
          centerX: (x0 + x1) * 0.5,
          centerZ: (minZ + maxZ) * 0.5,
          polygonVertices,
          gradeY: flatY,
        });
      }
    }
    return blocks;
  };

  const plan: TownTerracePlan = {
    north: buildBlocks('north_town', northRowZs, northFlatY),
    south: buildBlocks('south_town', southRowZs, southFlatY),
    northFlatY,
    southFlatY,
    northNodeY,
    southNodeY,
    czMid,
    northRowZs,
    southRowZs,
    northEnvelope,
    southEnvelope,
  };
  TOWN_TERRACE_CACHE.set(scenario.id, plan);
  return plan;
}

/**
 * Evaluates the flat horizontal town plateau elevation (asphalt/concrete top level)
 * inside either polygonal town district. Returns null outside the feathered embankment envelope.
 */
export function sampleSteppedTownGrade(
  x: number,
  z: number,
  plan: TownTerracePlan
): { gradeY: number; weight: number } | null {
  const featherWidthM = 52;
  const evalPolyDistrict = (
    poly: readonly Vec2[],
    flatY: number
  ): { gradeY: number; weight: number } | null => {
    if (isPointInPolygonXZ(x, z, poly)) {
      return { gradeY: flatY, weight: 1.0 };
    }
    const dist = minDistanceToPolygonEdges(x, z, poly);
    if (dist >= featherWidthM) return null;
    const weight = 1 - smoothstep(0, featherWidthM, dist);
    if (weight <= 0.001) return null;
    return { gradeY: flatY, weight };
  };

  return (
    evalPolyDistrict(plan.northEnvelope, plan.northFlatY) ??
    evalPolyDistrict(plan.southEnvelope, plan.southFlatY)
  );
}

function applyCoastalSandGrading(
  heights: Float32Array,
  xs: Float32Array,
  zs: Float32Array,
  scenario: ScenarioDefinition
): void {
  const cols = xs.length;
  const rows = zs.length;
  for (let iz = 0; iz < rows; iz++) {
    const z = zs[iz];
    const absZ = Math.abs(z);
    if (absZ < 540 || absZ > 1600) continue;
    const coastX = macroCoastlineX(z, scenario.id);
    const zBlend =
      smoothstep(540, 610, absZ) * (1 - smoothstep(1530, 1600, absZ));
    if (zBlend <= 0.001) continue;

    // Gentle flat coastal promenade band inland from the shoreline (coastX - 88 .. coastX - 2)
    const rowOff = iz * cols;
    for (let ix = 0; ix < cols; ix++) {
      const x = xs[ix];
      const rel = x - coastX;
      if (rel < -98 || rel > 4) continue;
      const xBlend = smoothstep(-98, -78, rel) * (1 - smoothstep(-10, 4, rel));
      const w = zBlend * xBlend;
      if (w <= 0.001) continue;
      const idx = rowOff + ix;
      const targetSandY = rel < -38 ? 3.2 : 2.1;
      heights[idx] = heights[idx] * (1 - w) + Math.min(heights[idx], targetSandY - SOIL_BELOW_ASPHALT_M) * w;
    }
  }
}

export interface MacroTerrainGrid {
  segX: number;
  segZ: number;
  xs: Float32Array;
  zs: Float32Array;
  heights: Float32Array;
}

const MACRO_TERRAIN_GRID_CACHE = new Map<ScenarioDefinition['id'], MacroTerrainGrid>();

export function getMacroTerrainGrid(scenario: ScenarioDefinition): MacroTerrainGrid {
  const cached = MACRO_TERRAIN_GRID_CACHE.get(scenario.id);
  if (cached) return cached;

  const segX = MACRO_TERRAIN_SEG_X;
  const segZ = MACRO_TERRAIN_SEG_Z;
  const cols = segX + 1;
  const rows = segZ + 1;
  const heights = new Float32Array(cols * rows);
  const terracePlan = getTownTerracePlan(scenario);

  for (let iz = 0; iz < rows; iz++) {
    const z = MACRO_TERRAIN_ZS[iz];
    const rowOffset = iz * cols;
    for (let ix = 0; ix < cols; ix++) {
      heights[rowOffset + ix] = macroTerrainHeightAt(MACRO_TERRAIN_XS[ix], z, scenario);
    }
  }

  // Smooth coastal promenade sand bed first so town terraces are never undercut at the east edge
  applyCoastalSandGrading(heights, MACRO_TERRAIN_XS, MACRO_TERRAIN_ZS, scenario);

  // Apply stepped flat urban block & road corridor grading (soil strictly 0.15m below grade)
  for (let iz = 0; iz < rows; iz++) {
    const z = MACRO_TERRAIN_ZS[iz];
    const rowOffset = iz * cols;
    for (let ix = 0; ix < cols; ix++) {
      const x = MACRO_TERRAIN_XS[ix];
      const tSample = sampleSteppedTownGrade(x, z, terracePlan);
      if (tSample) {
        const gradedSoilY = tSample.gradeY - SOIL_BELOW_ASPHALT_M;
        const idx = rowOffset + ix;
        heights[idx] = heights[idx] * (1 - tSample.weight) + gradedSoilY * tSample.weight;
      }
    }
  }

  const grid: MacroTerrainGrid = {
    segX,
    segZ,
    xs: MACRO_TERRAIN_XS,
    zs: MACRO_TERRAIN_ZS,
    heights,
  };
  MACRO_TERRAIN_GRID_CACHE.set(scenario.id, grid);
  return grid;
}

function findCellIndex(arr: Float32Array, val: number): number {
  let lo = 0;
  let hi = arr.length - 2;
  if (val <= arr[0]) return 0;
  if (val >= arr[hi + 1]) return hi;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= val) {
      if (val <= arr[mid + 1]) return mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, Math.min(arr.length - 2, lo));
}

// Exact barycentric height & slope on the rendered PlaneGeometry(segX, segZ) triangle surface
export function sampleMacroTerrainMeshY(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): { y: number; slope: number } {
  const grid = getMacroTerrainGrid(scenario);
  const ix = findCellIndex(grid.xs, x);
  const iz = findCellIndex(grid.zs, z);
  const cols = grid.segX + 1;

  const x0 = grid.xs[ix];
  const x1 = grid.xs[ix + 1];
  const z0 = grid.zs[iz];
  const z1 = grid.zs[iz + 1];

  const dx = x1 - x0 || 1;
  const dz = z1 - z0 || 1;
  const tx = clamp01((x - x0) / dx);
  const tz = clamp01((z - z0) / dz);

  // PlaneGeometry rotated -PI/2 splits cell (ix, iz) into (a, b, d) when tx + tz <= 1, else (b, c, d)
  const iA = iz * cols + ix;
  const iB = (iz + 1) * cols + ix;
  const iC = (iz + 1) * cols + ix + 1;
  const iD = iz * cols + ix + 1;

  const hA = grid.heights[iA];
  const hB = grid.heights[iB];
  const hC = grid.heights[iC];
  const hD = grid.heights[iD];

  if (tx + tz <= 1) {
    const y = hA + tx * (hD - hA) + tz * (hB - hA);
    const slope = Math.hypot((hD - hA) / dx, (hB - hA) / dz);
    return { y, slope };
  }
  const u = 1 - tx;
  const v = 1 - tz;
  const y = hC + u * (hB - hC) + v * (hD - hC);
  const slope = Math.hypot((hC - hB) / dx, (hC - hD) / dz);
  return { y, slope };
}

// Compute coordinates and exact elevation of the highest alpine peak in the basin
export function findHighestMacroPeak(scenario: ScenarioDefinition): {
  x: number;
  y: number;
  z: number;
} {
  const { minX, minZ, maxZ } = scenario.macroBounds;
  let bestX = minX * 0.8;
  let bestZ = 0;
  let bestY = -Infinity;

  for (let x = minX; x <= -2800; x += 180) {
    for (let z = minZ; z <= maxZ; z += 180) {
      const y = macroTerrainHeightAt(x, z, scenario);
      if (y > bestY) {
        bestY = y;
        bestX = x;
        bestZ = z;
      }
    }
  }
  const cx = bestX;
  const cz = bestZ;
  for (let x = cx - 180; x <= cx + 180; x += 30) {
    for (let z = cz - 180; z <= cz + 180; z += 30) {
      const y = macroTerrainHeightAt(x, z, scenario);
      if (y > bestY) {
        bestY = y;
        bestX = x;
        bestZ = z;
      }
    }
  }

  return { x: bestX, y: bestY, z: bestZ };
}

export interface WaterFieldSample {
  depthM: number;
  surfaceHeightM: number;
  vx: number;
  vz: number;
  speedMps: number;
  turbulence: number;
}

// L1 analytical hydrological flow field spanning full basin (mountain lake, gorge, river, floodplains, estuary, & open ocean)
export function sampleWaterField(
  x: number,
  z: number,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  timeS: number,
  floodWaterRiseM = 0
): WaterFieldSample {
  const sarCenter = riverCenterZ(x, scenario.id);
  const sarHalfW = macroRiverHalfWidth(x, scenario);
  const inSarCore =
    Math.abs(x) <= 88 &&
    Math.abs(z - sarCenter) <= sarHalfW + 4 &&
    floodWaterRiseM <= 0.001;

  if (inSarCore) {
    const bedY = groundHeightAt(x, z, scenario);
    const wave =
      scenario.baseWaveAmplitudeM *
      (0.6 * Math.sin(x * 0.35 - timeS * 2.1) +
        0.4 * Math.cos(z * 0.45 + timeS * 1.6));
    const surfaceHeightM = wave;
    const depthM = Math.max(0, surfaceHeightM - bedY);

    if (depthM <= 0.05) {
      return { depthM: 0, surfaceHeightM: 0, vx: 0, vz: 0, speedMps: 0, turbulence: 0 };
    }

    const normAcross = Math.min(1, Math.abs(z - sarCenter) / sarHalfW);
    const profileFactor = Math.max(0.25, 1.05 - 0.72 * normAcross * normAcross);
    const tangent = riverTangentAngle(x, scenario.id);
    let vx = config.currentSpeedMps * profileFactor * Math.cos(tangent);
    let vz = config.currentSpeedMps * profileFactor * Math.sin(tangent);
    let turbulence = 0.08 * (config.currentSpeedMps / 1.5);

    for (const obs of scenario.obstacles) {
      const dx = x - obs.x;
      const dz = z - obs.z;
      const distSq = dx * dx + dz * dz;
      const influenceR = obs.radius + 3.5;
      if (distSq < influenceR * influenceR && distSq > 0.01) {
        const dist = Math.sqrt(distSq);
        const strength = 1 - dist / influenceR;
        vx += (dx / dist) * strength * 0.85;
        vz += (dz / dist) * strength * 1.15;
        if (dx > 0 && Math.abs(dz) < obs.radius * 1.2) {
          vx *= 0.65;
          turbulence += 0.35 * strength;
        }
      }
    }

    return {
      depthM,
      surfaceHeightM,
      vx,
      vz,
      speedMps: Math.hypot(vx, vz),
      turbulence: Math.min(1, turbulence),
    };
  }

  // Macro watershed: alpine lake & dam reservoir, gorge river, flood-expanded valley, estuary, & open sea
  const dam = getGlacialDamInfo(scenario);
  const bedY = macroTerrainHeightAt(x, z, scenario);
  const lakeDist = mountainLakeNormalizedDist(x, z, scenario.id);
  const inLakeOrReservoir =
    lakeDist <= 1.06 ||
    (x >= -2460 &&
      x <= damReservoirUpstreamStopX(z - dam.z, dam) &&
      Math.abs(z - dam.z) <= 155);

  if (inLakeOrReservoir) {
    const wave =
      scenario.baseWaveAmplitudeM *
      0.85 *
      (0.6 * Math.sin(x * 0.22 - timeS * 1.6) + 0.4 * Math.cos(z * 0.25 + timeS * 1.3));
    const surfaceHeightM = MOUNTAIN_LAKE_SURFACE_Y + wave;
    const depthM = Math.max(0, surfaceHeightM - bedY);
    if (depthM <= 0.05) {
      return { depthM: 0, surfaceHeightM, vx: 0, vz: 0, speedMps: 0, turbulence: 0 };
    }
    const vx = 0.22 + config.windSpeedMps * 0.03;
    const vz = Math.sin(x * 0.01 + timeS * 0.15) * 0.14;
    return {
      depthM,
      surfaceHeightM,
      vx,
      vz,
      speedMps: Math.hypot(vx, vz),
      turbulence: 0.08,
    };
  }

  const coastX = macroCoastlineX(z, scenario.id);
  const floodAtten = 1 - smoothstep(coastX - 180, coastX + 350, x);
  const inOpenOcean = x > coastX + 80;
  const wave =
    scenario.baseWaveAmplitudeM *
    (inOceanMultiplier(x, coastX)) *
    (0.6 * Math.sin(x * 0.35 - timeS * 2.1) +
      0.4 * Math.cos(z * 0.45 + timeS * 1.6));
  const baseSurface = upperRiverSurfaceY(x) + floodWaterRiseM * floodAtten;
  const surfaceHeightM = baseSurface + wave;
  const depthM = Math.max(0, surfaceHeightM - bedY);

  if (depthM <= 0.05) {
    return { depthM: 0, surfaceHeightM, vx: 0, vz: 0, speedMps: 0, turbulence: 0 };
  }

  let vx = 0;
  let vz = 0;
  let turbulence = 0.08 * (config.currentSpeedMps / 1.5);

  if (!inOpenOcean) {
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = Math.max(8, macroRiverHalfWidth(x, scenario) + floodWaterRiseM * 14);
    const normAcross = Math.min(1, Math.abs(z - cz) / hw);
    const profileFactor = Math.max(0.28, 1.05 - 0.72 * normAcross * normAcross);
    const dzdx = (macroRiverCenterZ(x + 2, scenario.id) - macroRiverCenterZ(x - 2, scenario.id)) / 4;
    const tangent = Math.atan2(dzdx, 1);
    const estuaryDamp = 1 - 0.30 * smoothstep(260, coastX + 120, x);
    const floodVelocityBoost = 1 + Math.min(0.65, floodWaterRiseM * 0.22 * floodAtten);
    const speedMag = config.currentSpeedMps * profileFactor * estuaryDamp * floodVelocityBoost;
    vx = speedMag * Math.cos(tangent);
    vz = speedMag * Math.sin(tangent) + (x > 260 ? ((z - cz) / hw) * 0.22 : 0);
  } else {
    // Open sea: river outflow plume smoothly transitions into coastal ocean & island-deflected drift
    const plumeX = Math.exp(-Math.max(0, x - coastX) / 680);
    const plumeZ = Math.exp(-(z * z) / (1050 * 1050));
    const plumeStrength = plumeX * plumeZ;
    const floodPlumeBoost = 1 + Math.min(0.45, floodWaterRiseM * 0.16);
    vx =
      config.currentSpeedMps * (0.36 + 0.58 * plumeStrength * floodPlumeBoost) +
      Math.max(0, config.windSpeedMps) * 0.05;
    vz =
      Math.sin(x * 0.0024 + z * 0.002) * 0.30 +
      ((scenario.id === 'coastal_island_surge' ? 0.26 : 0.12) * plumeStrength) +
      config.windSpeedMps * 0.025;
    turbulence = Math.min(1, 0.14 + (config.windSpeedMps / 14) * 0.28);

    // Currents deflect naturally around offshore islands
    const islands = getCoastalIslands(scenario.id);
    for (const isl of islands) {
      const dx = x - isl.x;
      const dz = z - isl.z;
      const rBound = Math.max(isl.rx, isl.rz) * 1.45;
      const dist = Math.hypot(dx, dz);
      if (dist < rBound && dist > 1) {
        const push = (1 - dist / rBound) * 0.9;
        vx += (dx / dist) * push;
        vz += (dz / dist) * push * 1.3;
      }
    }
  }

  for (const obs of scenario.obstacles) {
    const dx = x - obs.x;
    const dz = z - obs.z;
    const distSq = dx * dx + dz * dz;
    const influenceR = obs.radius + 3.5;
    if (distSq < influenceR * influenceR && distSq > 0.01) {
      const dist = Math.sqrt(distSq);
      const strength = 1 - dist / influenceR;
      vx += (dx / dist) * strength * 0.85;
      vz += (dz / dist) * strength * 1.15;
      if (dx > 0 && Math.abs(dz) < obs.radius * 1.2) {
        vx *= 0.65;
        turbulence += 0.35 * strength;
      }
    }
  }

  return {
    depthM,
    surfaceHeightM,
    vx,
    vz,
    speedMps: Math.hypot(vx, vz),
    turbulence: Math.min(1, turbulence),
  };
}

function inOceanMultiplier(x: number, coastX: number): number {
  return 1 + 0.55 * smoothstep(coastX - 80, coastX + 420, x);
}

export interface WindFieldSample {
  vx: number;
  vz: number;
  speedMps: number;
  gustFactor: number;
  turbulence: number;
  baseSpeedMps: number;
}

// Spatio-temporal river valley wind, travelling gusts, obstacle wake eddies & landslide airblast
export function sampleWindField(
  x: number,
  z: number,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  timeS: number,
  landslideSurgeIntensity = 0
): WindFieldSample {
  const baseWind = Math.max(0, config.windSpeedMps);
  const tangent = riverTangentAngle(x, scenario.id);
  const prevailingAngle =
    scenario.id === 'mountain_flash'
      ? tangent + 0.62
      : scenario.id === 'urban_flood'
        ? tangent - 0.85
        : scenario.id === 'coastal_island_surge'
          ? tangent + 0.42
          : tangent + 0.72;

  const cz = macroRiverCenterZ(x, scenario.id);
  const bankRatio = Math.min(1.4, Math.abs(z - cz) / Math.max(4, macroRiverHalfWidth(x, scenario)));
  const valleyChannel = 1.0 - 0.16 * bankRatio * bankRatio + 0.08 * Math.sin(x * 0.04);

  const gustWaveA = Math.sin(x * 0.085 - timeS * 1.45 + z * 0.04);
  const gustWaveB = Math.cos(x * 0.14 + z * 0.11 - timeS * 2.15);
  const gustFactor = Math.max(0.45, Math.min(1.85, 1.0 + 0.34 * gustWaveA + 0.22 * gustWaveB));

  const dirJitter =
    0.18 * Math.sin(x * 0.11 + z * 0.09 - timeS * 1.9) +
    0.11 * Math.cos(z * 0.24 + timeS * 2.7);

  const airblastBoost = landslideSurgeIntensity > 0.02 ? landslideSurgeIntensity * 4.2 : 0;
  const effMag = (baseWind * valleyChannel * gustFactor) + airblastBoost;
  const angle = prevailingAngle + dirJitter;

  let vx = Math.cos(angle) * effMag;
  let vz = Math.sin(angle) * effMag;
  let turbulence = Math.min(
    1,
    0.08 +
      (baseWind / 14) * 0.38 +
      Math.max(0, gustFactor - 1.05) * 0.35 +
      bankRatio * 0.1 +
      landslideSurgeIntensity * 0.35
  );

  const eddyDrive = Math.min(1, (baseWind + airblastBoost) * 0.45);
  if (eddyDrive > 0.001) {
    for (const obs of scenario.obstacles) {
      const dx = x - obs.x;
      const dz = z - obs.z;
      const distSq = dx * dx + dz * dz;
      const r = obs.radius + 5.5;
      if (distSq < r * r && distSq > 0.01) {
        const dist = Math.sqrt(distSq);
        const strength = (1 - dist / r) * eddyDrive;
        const eddySign = dz >= 0 ? 1 : -1;
        vx += (-dz / dist) * eddySign * strength * (0.6 + baseWind * 0.18);
        vz += (dx / dist) * eddySign * strength * (0.6 + baseWind * 0.18);
        turbulence = Math.min(1, turbulence + 0.32 * strength);
      }
    }
  }

  return {
    vx,
    vz,
    speedMps: Math.hypot(vx, vz),
    gustFactor,
    turbulence,
    baseSpeedMps: baseWind,
  };
}

// Local ENU meters <-> WGS-84 Latitude/Longitude conversion
const METERS_PER_DEG_LAT = 111132.92;

export function localToGeo(pos: Vec2, origin: GeoCoord): GeoCoord {
  const metersPerDegLng =
    111412.84 * Math.cos((origin.lat * Math.PI) / 180);
  return {
    lat: Number((origin.lat - pos.z / METERS_PER_DEG_LAT).toFixed(6)),
    lng: Number((origin.lng + pos.x / metersPerDegLng).toFixed(6)),
  };
}

export function geoToLocal(geo: GeoCoord, origin: GeoCoord): Vec2 {
  const metersPerDegLng =
    111412.84 * Math.cos((origin.lat * Math.PI) / 180);
  return {
    x: (geo.lng - origin.lng) * metersPerDegLng,
    z: (origin.lat - geo.lat) * METERS_PER_DEG_LAT,
  };
}
