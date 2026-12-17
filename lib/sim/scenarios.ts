import { MissionConfig, ScenarioDefinition, ScenarioId } from './types';

export const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  river_flood: {
    id: 'river_flood',
    name: 'Zarafshan River Floodplain',
    region: 'Samarkand Basin, Uzbekistan',
    hazardType: 'Inland River Flood (MVP Baseline)',
    fidelityLevel: 'L1-Analytical',
    originGeo: { lat: 39.6542, lng: 66.9597 },
    crs: 'EPSG:4326 / Local ENU (m)',
    bounds: { minX: -2060, maxX: 2600, minZ: -1600, maxZ: 1600 },
    macroBounds: { minX: -9400, maxX: 3600, minZ: -4400, maxZ: 4400 },
    maxPeakElevationM: 4320,
    riverHalfWidth: 46,
    channelSlope: 0.002,
    baseCurrentMps: 1.45,
    baseWaveAmplitudeM: 0.18,
    waterColorHex: '#184b63',
    terrainColorHex: '#3f4a3c',
    droneStart: { x: -24, y: 15, z: -13 },
    usvStart: { x: -32, z: 5, headingRad: 0 },
    humanStart: { x: 14, z: -3 },
    obstacles: [
      {
        id: 'obs-pier-1',
        label: 'Bridge Pier North',
        kind: 'pier',
        x: -10,
        z: -6,
        radius: 2.6,
        height: 4.5,
      },
      {
        id: 'obs-debris-1',
        label: 'Uprooted Timber Raft',
        kind: 'debris',
        x: 4,
        z: 5,
        radius: 2.4,
        height: 1.2,
      },
      {
        id: 'obs-rock-1',
        label: 'Submerged Shoal Boulders',
        kind: 'rock',
        x: -22,
        z: -8,
        radius: 2.2,
        height: 1.6,
      },
      {
        id: 'obs-debris-2',
        label: 'Flooded Pontoon Wreck',
        kind: 'debris',
        x: 24,
        z: 8,
        radius: 2.5,
        height: 1.3,
      },
    ],
    searchWaypoints: [
      { x: -34, z: -24 },
      { x: -12, z: -24 },
      { x: 12, z: -24 },
      { x: 34, z: -24 },
      { x: 34, z: 0 },
      { x: 12, z: 0 },
      { x: -12, z: 0 },
      { x: -34, z: 0 },
      { x: -34, z: 24 },
      { x: 12, z: 24 },
      { x: 34, z: 24 },
      // Downstream lower valley, estuary, delta, and open-ocean search corridor
      { x: 140, z: -10 },
      { x: 380, z: 0 },
      { x: 680, z: 12 },
      { x: 920, z: 0 },
      { x: 1180, z: -20 },
      { x: 1450, z: 0 },
      // Upstream mountain gorge corridor towards dam
      { x: -180, z: -20 },
      { x: -600, z: -45 },
      { x: -1200, z: -75 },
      { x: -1600, z: -95 },
    ],
    summary:
      'Primary MVP river-flood rescue sector featuring steady downstream advection, bridge pier eddy wake, floating timber debris, and unobstructed sightlines.',
  },
  urban_flood: {
    id: 'urban_flood',
    name: 'Anhor Urban Canal Overflow',
    region: 'Tashkent Metro, Uzbekistan',
    hazardType: 'Urban Flood & Submerged Infrastructure',
    fidelityLevel: 'L1-Analytical',
    originGeo: { lat: 41.3111, lng: 69.2797 },
    crs: 'EPSG:4326 / Local ENU (m)',
    bounds: { minX: -2060, maxX: 2600, minZ: -1600, maxZ: 1600 },
    macroBounds: { minX: -9400, maxX: 3600, minZ: -4400, maxZ: 4400 },
    maxPeakElevationM: 4180,
    riverHalfWidth: 48,
    channelSlope: 0.0015,
    baseCurrentMps: 1.15,
    baseWaveAmplitudeM: 0.14,
    waterColorHex: '#1f4456',
    terrainColorHex: '#3b424c',
    droneStart: { x: -40, y: 26, z: -22 },
    usvStart: { x: -44, z: -8, headingRad: 0.1 },
    humanStart: { x: 20, z: 5 },
    obstacles: [
      {
        id: 'obs-bldg-1',
        label: 'Flooded Substation Block',
        kind: 'building',
        x: -14,
        z: 4,
        radius: 3.8,
        height: 5.5,
      },
      {
        id: 'obs-debris-3',
        label: 'Drifting Vehicle Hulks',
        kind: 'debris',
        x: 3,
        z: -5,
        radius: 2.8,
        height: 1.7,
      },
      {
        id: 'obs-pier-2',
        label: 'Concrete Overpass Pillar',
        kind: 'pier',
        x: 11,
        z: 10,
        radius: 2.5,
        height: 5.0,
      },
      {
        id: 'obs-debris-4',
        label: 'Container Obstruction',
        kind: 'debris',
        x: -26,
        z: -2,
        radius: 2.6,
        height: 2.0,
      },
    ],
    searchWaypoints: [
      { x: -35, z: -24 },
      { x: 0, z: -24 },
      { x: 35, z: -24 },
      { x: 35, z: 2 },
      { x: 0, z: 2 },
      { x: -35, z: 2 },
      { x: -35, z: 24 },
      { x: 35, z: 24 },
      { x: 150, z: -10 },
      { x: 420, z: 5 },
      { x: 780, z: 0 },
      { x: 1050, z: -15 },
      { x: -200, z: -20 },
      { x: -800, z: -60 },
      { x: -1400, z: -90 },
    ],
    summary:
      'Inundated urban canal corridor with submerged concrete blocks, drifting debris, and structural sightline occlusion testing USV rerouting.',
  },
  mountain_flash: {
    id: 'mountain_flash',
    name: 'Sokh Valley Flash Flood',
    region: 'Fergana Foothills, Uzbekistan',
    hazardType: 'Mountain Flash Flood & Debris Flow',
    fidelityLevel: 'L1-Analytical',
    originGeo: { lat: 39.9612, lng: 71.1325 },
    crs: 'EPSG:4326 / Local ENU (m)',
    bounds: { minX: -2060, maxX: 2600, minZ: -1600, maxZ: 1600 },
    macroBounds: { minX: -9400, maxX: 3600, minZ: -4400, maxZ: 4400 },
    maxPeakElevationM: 4520,
    riverHalfWidth: 36,
    channelSlope: 0.008,
    baseCurrentMps: 2.35,
    baseWaveAmplitudeM: 0.34,
    waterColorHex: '#254a54',
    terrainColorHex: '#4f463b',
    droneStart: { x: -36, y: 28, z: -24 },
    usvStart: { x: -40, z: 2, headingRad: 0 },
    humanStart: { x: 10, z: -2 },
    obstacles: [
      {
        id: 'obs-rock-2',
        label: 'Granite Choke Boulder',
        kind: 'rock',
        x: -15,
        z: -3,
        radius: 3.1,
        height: 3.2,
      },
      {
        id: 'obs-rock-3',
        label: 'Valley Mid-Channel Outcrop',
        kind: 'rock',
        x: 2,
        z: 4,
        radius: 2.7,
        height: 2.8,
      },
      {
        id: 'obs-debris-5',
        label: 'Mudflow Tree Jam',
        kind: 'debris',
        x: 22,
        z: -4,
        radius: 2.6,
        height: 1.5,
      },
    ],
    searchWaypoints: [
      { x: -32, z: -18 },
      { x: 0, z: -18 },
      { x: 32, z: -18 },
      { x: 32, z: 16 },
      { x: 0, z: 16 },
      { x: -32, z: 16 },
      { x: 140, z: -8 },
      { x: 420, z: 10 },
      { x: 800, z: -5 },
      { x: 1120, z: -20 },
      { x: -160, z: -25 },
      { x: -750, z: -55 },
      { x: -1350, z: -85 },
    ],
    summary:
      'High-energy mountain gorge runoff with strong downstream drift, steeper wave chop, boulder chokes, and accelerated swimmer fatigue.',
  },
  dam_reservoir: {
    id: 'dam_reservoir',
    name: "To'g'on Suv Ombori USV Sinovi",
    region: "Muzlik Ko'li & Arch To'g'on",
    hazardType: 'Dam Reservoir USV & Hydrological Surge Test',
    fidelityLevel: 'L1-Analytical',
    originGeo: { lat: 39.7124, lng: 67.2041 },
    crs: 'EPSG:4326 / Local ENU (m)',
    bounds: { minX: -2060, maxX: 2600, minZ: -1600, maxZ: 1600 },
    macroBounds: { minX: -9400, maxX: 3600, minZ: -4400, maxZ: 4400 },
    maxPeakElevationM: 4480,
    riverHalfWidth: 46,
    channelSlope: 0.0025,
    baseCurrentMps: 1.55,
    baseWaveAmplitudeM: 0.24,
    waterColorHex: '#134e6f',
    terrainColorHex: '#3f4a3c',
    droneStart: { x: -24, y: 18, z: -13 },
    usvStart: { x: -32, z: 5, headingRad: 0 },
    humanStart: { x: 14, z: -3 },
    obstacles: [
      {
        id: 'obs-pier-res-1',
        label: 'Bridge Pier North',
        kind: 'pier',
        x: -10,
        z: -6,
        radius: 2.6,
        height: 4.5,
      },
      {
        id: 'obs-debris-res-1',
        label: 'Timber Drift Raft',
        kind: 'debris',
        x: 6,
        z: 4,
        radius: 2.3,
        height: 1.2,
      },
      {
        id: 'obs-rock-res-1',
        label: 'Granite Channel Rock',
        kind: 'rock',
        x: -20,
        z: -7,
        radius: 2.2,
        height: 1.6,
      },
    ],
    searchWaypoints: [
      { x: -34, z: -22 },
      { x: 0, z: -22 },
      { x: 34, z: -22 },
      { x: 34, z: 20 },
      { x: 0, z: 20 },
      { x: -34, z: 20 },
      { x: 160, z: -12 },
      { x: 440, z: 8 },
      { x: 860, z: 0 },
      { x: 1200, z: -15 },
      { x: -220, z: -30 },
      { x: -900, z: -65 },
      { x: -1500, z: -90 },
    ],
    summary:
      "Ikki baravar ko'tarilgan to'g'on suv omborida joylashgan USV sinov ssenariysi hamda yomg'ir, musson, sunami va ko'chki toshqini tekshiruvi.",
  },
  coastal_island_surge: {
    id: 'coastal_island_surge',
    name: 'Orol & Ochiq Dengiz Toshqini',
    region: "Sohil Deltasi & Orol Bo'g'ozi",
    hazardType: 'Coastal Flood Surge & Offshore Island Drift',
    fidelityLevel: 'L1-Analytical',
    originGeo: { lat: 40.184, lng: 53.215 },
    crs: 'EPSG:4326 / Local ENU (m)',
    bounds: { minX: -2060, maxX: 2600, minZ: -1600, maxZ: 1600 },
    macroBounds: { minX: -9400, maxX: 3600, minZ: -4400, maxZ: 4400 },
    maxPeakElevationM: 4380,
    riverHalfWidth: 52,
    channelSlope: 0.0018,
    baseCurrentMps: 2.15,
    baseWaveAmplitudeM: 0.36,
    waterColorHex: '#114b6e',
    terrainColorHex: '#3c4b3f',
    droneStart: { x: 750, y: 24, z: -12 },
    usvStart: { x: 640, z: 18, headingRad: 0 },
    humanStart: { x: 855, z: -20 },
    obstacles: [
      {
        id: 'obs-coast-rock-1',
        label: 'Estuary Reef Outcrop',
        kind: 'rock',
        x: 725,
        z: 6,
        radius: 3.4,
        height: 3.2,
      },
      {
        id: 'obs-coast-debris-1',
        label: 'Storm Surge Drift Timber',
        kind: 'debris',
        x: 785,
        z: -12,
        radius: 2.8,
        height: 1.4,
      },
      {
        id: 'obs-coast-pier-1',
        label: 'Submerged Coastal Marker Pile',
        kind: 'pier',
        x: 910,
        z: 10,
        radius: 3.0,
        height: 4.8,
      },
      {
        id: 'obs-coast-rock-2',
        label: 'Offshore Channel Shoal',
        kind: 'rock',
        x: 1030,
        z: -24,
        radius: 3.6,
        height: 2.9,
      },
    ],
    searchWaypoints: [
      { x: 740, z: -22 },
      { x: 920, z: -22 },
      { x: 1120, z: -22 },
      { x: 1120, z: 0 },
      { x: 920, z: 0 },
      { x: 740, z: 0 },
      { x: 740, z: 22 },
      { x: 920, z: 22 },
      { x: 1120, z: 22 },
      { x: 1240, z: 8 },
    ],
    summary:
      "Daryo quyilish deltasi va ochiq dengizdagi orol atrofidagi kuchli toshqin oqimi — USV kemasi odamni topguncha dengiz va orol bo'ylab suv orqali uzluksiz ta'qib qiladi.",
  },
};

export function createDefaultConfig(
  scenarioId: ScenarioId = 'river_flood',
  seed = 20261208
): MissionConfig {
  const sc = SCENARIOS[scenarioId];
  return {
    scenarioId,
    seed,
    currentSpeedMps: sc.baseCurrentMps,
    windSpeedMps:
      scenarioId === 'mountain_flash'
        ? 6.5
        : scenarioId === 'coastal_island_surge'
          ? 7.2
          : 3.2,
    waterTurbidity:
      scenarioId === 'mountain_flash'
        ? 0.65
        : scenarioId === 'coastal_island_surge'
          ? 0.45
          : 0.35,
    sunGlare: scenarioId === 'coastal_island_surge' ? 0.32 : 0.25,
    fatigueRate:
      scenarioId === 'mountain_flash'
        ? 1.45
        : scenarioId === 'coastal_island_surge'
          ? 1.25
          : 1.0,
    initialSwimmerCapacity: 0.65,
    commsDropEnabled: false,
    rangeSensorAvailable: true,
    droneSearchAltitudeM: sc.droneStart.y,
    usvMaxSpeedMps: scenarioId === 'coastal_island_surge' ? 6.2 : 4.8,
    safetyMarginM: 3.0,
    personPresent: true,
    obstacleCount: sc.obstacles.length,
  };
}

// Deterministic extra river/coastal obstacles (fluvial boulders & fallen tree trunks) when user scales obstacleCount (0..12)
export function buildConfigurableObstacles(
  scenario: ScenarioDefinition,
  requestedCount?: number,
  seed = 20261208
) {
  const targetCount = Math.max(
    0,
    Math.min(12, Math.round(requestedCount ?? scenario.obstacles.length))
  );
  if (targetCount <= scenario.obstacles.length) {
    return scenario.obstacles.slice(0, targetCount);
  }

  const out = [...scenario.obstacles];
  let s = (seed ^ 0x9e3779b9) | 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const isCoastal = scenario.id === 'coastal_island_surge';
  let attempts = 0;
  while (out.length < targetCount && attempts < 80) {
    attempts++;
    const idx = out.length;
    const x = isCoastal ? 660 + rand() * 440 : -40 + rand() * 82;
    const cz = isCoastal
      ? 0
      : (scenario.id === 'urban_flood' ? 2.5 : scenario.id === 'mountain_flash' ? 4.5 : 4.0) *
        Math.sin(
          x * (scenario.id === 'urban_flood' ? 0.045 : scenario.id === 'mountain_flash' ? 0.065 : 0.05)
        );
    const spanZ = isCoastal ? 90 : scenario.riverHalfWidth * 0.68;
    const z = cz + (rand() * 2 - 1) * spanZ;
    // Keep clear of USV start, human start, and existing obstacles
    if (Math.hypot(x - scenario.usvStart.x, z - scenario.usvStart.z) < 7.5) continue;
    if (Math.hypot(x - scenario.humanStart.x, z - scenario.humanStart.z) < 6.5) continue;
    if (out.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 5.2)) continue;

    const isWood = idx % 2 === 0;
    out.push({
      id: `obs-dyn-${idx}`,
      label: isWood ? `Uprooted River Trunk #${idx}` : `Fluvial Shoal Boulder #${idx}`,
      kind: isWood ? 'debris' : 'rock',
      x: Number(x.toFixed(2)),
      z: Number(z.toFixed(2)),
      radius: isWood ? Number((2.1 + rand() * 0.7).toFixed(2)) : Number((2.0 + rand() * 0.8).toFixed(2)),
      height: isWood ? 1.3 : Number((1.4 + rand() * 1.1).toFixed(2)),
    });
  }

  return out;
}
