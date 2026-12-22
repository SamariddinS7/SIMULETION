import {
  groundHeightAt,
  isInsideDamClearance,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  MOUNTAIN_LAKE_CENTER_X,
  MOUNTAIN_LAKE_CENTER_Z,
  MOUNTAIN_LAKE_SURFACE_Y,
  mountainLakeNormalizedDist,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from './hydrology';
import { ScenarioDefinition } from './types';
import {
  BOTANICAL_SPECIES_CATALOG,
  BotanicalSpecies,
  MORPHOLOGY_3D_CODES,
} from './botanicalCatalog';
import { isInsideUrbanOrCoastalInfrastructure } from './worldInfrastructure';

export type VegetationSpecies =
  | 'fluffy_oak'
  | 'fluffy_alder'
  | 'mountain_pine'
  | 'fluffy_shrub'
  | 'bamboo'
  | 'meadow_grass'
  | 'shore_reed';

export const VEGETATION_SPECIES_LIST: VegetationSpecies[] = [
  'fluffy_oak',
  'fluffy_alder',
  'mountain_pine',
  'fluffy_shrub',
  'bamboo',
  'meadow_grass',
  'shore_reed',
];

// Baseline counts before 100x scaling (for verification & regression tests):
export const VEGETATION_BASELINE_COUNTS = {
  treesAndShrubs: 563,
  groundFlora: 3420,
  total: 3983,
} as const;

export const VEGETATION_TARGET_100X = {
  treesAndShrubs: 56300,
  groundFlora: 342000,
  total: 398300,
} as const;

export const WOODY_STRIDE = 10; // [x, y, z, scale, rotY, morphCode(0..9), tintR, tintG, tintB, speciesId(0..79)]

export interface VegetationChunk {
  id: number;
  cx: number;
  cz: number;
  radius: number;
  isInnerCorridor: boolean;
  // Tree/shrub stride = 10 floats: [x, y, z, scale, rotY, morphCode(0..9), tintR, tintG, tintB, speciesId(0..79)]
  woodyCount: number;
  woodyData: Float32Array;
  // Grass stride = 6 floats: [x, y, z, scale, rotY, tintScalar]
  grassCount: number;
  grassData: Float32Array;
  // Reed stride = 5 floats: [x, y, z, scale, rotY]
  reedCount: number;
  reedData: Float32Array;
}

export interface BasinVegetationPlan {
  chunks: VegetationChunk[];
  countsBySpecies: Record<VegetationSpecies, number>;
  countsBySpeciesId: number[]; // Length 80 matching BOTANICAL_SPECIES_CATALOG
  distinctSpeciesCount: number;
  climateBreakdown: Record<BotanicalSpecies['climateZone'], number>;
  treesAndShrubsTotal: number;
  groundFloraTotal: number;
  grandTotal: number;
}

export type ChunkLodTier = 0 | 1 | 2 | -1;

// Deterministic Mulberry32 PRNG
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// Smooth organic forest grove density mask (avoids artificial grid-uniform tree scatter)
export function forestGroveMask(x: number, z: number): number {
  const macro =
    0.5 +
    0.28 * Math.sin(x * 0.0019 + Math.cos(z * 0.0023) * 1.4) +
    0.22 * Math.cos(z * 0.0027 - Math.sin(x * 0.0016) * 1.2);
  const meso =
    0.5 +
    0.32 * Math.sin(x * 0.0085 + z * 0.0062) +
    0.18 * Math.cos(x * 0.017 - z * 0.014);
  return clamp01(macro * 0.62 + meso * 0.38);
}

// Nanites-inspired screen-space distance & cluster LOD selection
export function selectChunkLodTier(
  distanceToChunkEdgeM: number,
  isInnerCorridor: boolean
): ChunkLodTier {
  if (distanceToChunkEdgeM > 14500) return -1;
  if (isInnerCorridor) {
    if (distanceToChunkEdgeM < 320) return 0;
    if (distanceToChunkEdgeM < 1450) return 1;
    return 2;
  }
  if (distanceToChunkEdgeM < 280) return 0;
  if (distanceToChunkEdgeM < 1450) return 1;
  return 2;
}

// 80-Species Botanical Catalog selection based on climate zone, elevation (m), slope, and moisture
export function pickBotanicalSpecies(
  elevationM: number,
  slope: number,
  distFromBankM: number,
  roll: number,
  xCoord = 0
): BotanicalSpecies | null {
  if (elevationM < 0.35 || elevationM > 4300 || slope > 0.78) return null;

  const eligible = BOTANICAL_SPECIES_CATALOG.filter(
    (s) => elevationM >= s.minElevationM && elevationM <= s.maxElevationM && slope <= s.maxSlope
  );
  if (eligible.length === 0) return null;

  // Tropical & Coastal warm oasis bias near sea/estuary & warm low valley (< 180m)
  if (elevationM < 160 && xCoord > 180) {
    const warm = eligible.filter(
      (s) => s.climateZone === 'tropical' || s.climateZone === 'subtropical' || s.climateZone === 'coastal'
    );
    if (warm.length > 0 && roll < 0.82) {
      const idx = Math.floor((roll / 0.82) * warm.length * 0.999);
      return warm[idx] || warm[0];
    }
  }

  // Riparian & Lake-shore moisture-loving flora
  if (distFromBankM < 26 && elevationM < 1500) {
    const riparianEligible = eligible.filter(
      (s) =>
        s.climateZone === 'riparian' ||
        s.climateZone === 'coastal' ||
        s.canopyStyle === 'bamboo_culm' ||
        s.preferredMoisture >= 0.75
    );
    if (riparianEligible.length > 0 && roll < 0.78) {
      const idx = Math.floor((roll / 0.78) * riparianEligible.length * 0.999);
      return riparianEligible[idx] || riparianEligible[0];
    }
  }

  // Subalpine & boreal cold-climate conifer belt (elevation > 1000m)
  if (elevationM > 1000 && elevationM <= 2750) {
    const coniferBias = Math.min(0.88, 0.42 + (elevationM - 1000) / 1500);
    const conifers = eligible.filter((s) => s.canopyStyle === 'needle_conifer');
    if (conifers.length > 0 && roll < coniferBias) {
      const idx = Math.floor((roll / coniferBias) * conifers.length * 0.999);
      return conifers[idx] || conifers[0];
    }
  }

  // High alpine tundra & krummholz (> 2400m)
  if (elevationM > 2400) {
    const alpinePool = eligible.filter((s) => s.climateZone === 'alpine' || s.climateZone === 'subalpine');
    if (alpinePool.length > 0) {
      const idx = Math.floor(roll * alpinePool.length * 0.999);
      return alpinePool[idx] || alpinePool[0];
    }
  }

  const idx = Math.floor(roll * eligible.length * 0.999);
  return eligible[idx] || eligible[0];
}

export function botanicalToArchetypeCode(sp: BotanicalSpecies): number {
  return MORPHOLOGY_3D_CODES[sp.morphology3D];
}

export function botanicalToSpeciesName(
  sp: BotanicalSpecies
): 'fluffy_oak' | 'fluffy_alder' | 'mountain_pine' | 'fluffy_shrub' | 'bamboo' {
  if (sp.canopyStyle === 'needle_conifer') return 'mountain_pine';
  if (sp.canopyStyle === 'bamboo_culm') return 'bamboo';
  if (sp.canopyStyle === 'shrub_cluster' || sp.canopyStyle === 'dwarf_krummholz') return 'fluffy_shrub';
  if (sp.climateZone === 'riparian' || sp.canopyStyle === 'palm_frond') return 'fluffy_alder';
  return 'fluffy_oak';
}

export function pickBiomeWoodySpecies(
  x: number,
  z: number,
  elevationM: number,
  slope: number,
  distFromBankM: number,
  coastX: number,
  roll: number
): VegetationSpecies | null {
  if (slope > 0.78 || elevationM < 0.35 || elevationM > 4300) return null;
  const bot = pickBotanicalSpecies(elevationM, slope, distFromBankM, roll, x);
  if (!bot) return null;
  return botanicalToSpeciesName(bot);
}

function isClearOfSarStructures(x: number, z: number, scenario: ScenarioDefinition): boolean {
  if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) return false;
  const cz = macroRiverCenterZ(x, scenario.id);
  const hw = macroRiverHalfWidth(x, scenario);
  if (Math.abs(z - cz) < hw + 0.55) return false;

  // Rescue station jetty near (-35..-42, stationZ)
  const stationZ = macroRiverCenterZ(-35, scenario.id) + macroRiverHalfWidth(-35, scenario) + 3.2;
  if (
    x > -45 &&
    x < -27 &&
    z > stationZ - 4.8 &&
    z < stationZ + 7.2
  ) {
    return false;
  }
  if (Math.hypot(x - scenario.droneStart.x, z - scenario.droneStart.z) < 4.8) return false;
  // Relocated communication tower pad at x = -1500m, 20m away from river bank
  const towerCz = macroRiverCenterZ(-1500, scenario.id);
  const towerOffset = macroRiverHalfWidth(-1500, scenario) + 20;
  if (
    Math.hypot(x - -1500, z - (towerCz + towerOffset)) < 14 ||
    Math.hypot(x - -1500, z - (towerCz - towerOffset)) < 14
  ) {
    return false;
  }
  // River obstacles
  for (const obs of scenario.obstacles) {
    if (Math.hypot(x - obs.x, z - obs.z) < obs.radius + 1.8) return false;
  }
  return true;
}

function sampleExactTerrainHeightAndSlope(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): { y: number; slope: number } {
  const meshSample = sampleMacroTerrainMeshY(x, z, scenario);
  if (Math.abs(x) < 110 && Math.abs(z) < 130) {
    // Keep exact bank detail in SAR valley while never diverging below rendered triangle
    const ySar = groundHeightAt(x, z, scenario);
    return { y: Math.min(meshSample.y, ySar) * 0.25 + meshSample.y * 0.75, slope: meshSample.slope };
  }
  return meshSample;
}

export interface HeroWorldTree {
  species: 'oak' | 'pine';
  x: number;
  y: number;
  z: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  tintR: number;
  tintG: number;
  tintB: number;
}

export const HERO_TREES_PER_SPECIES = 1000;

export function isValidDryTreeSite(
  x: number,
  z: number,
  scenario: ScenarioDefinition,
  minElevationM = 1.0,
  maxElevationM = 2950,
  maxSlope = 0.56
): { ok: true; y: number; slope: number } | { ok: false } {
  if (!isClearOfSarStructures(x, z, scenario)) return { ok: false };
  if (isInsideDamClearance(x, z, scenario)) return { ok: false };

  const coastX = macroCoastlineX(z, scenario.id);
  if (x >= coastX - 24) return { ok: false };

  const cz = macroRiverCenterZ(x, scenario.id);
  const hw = macroRiverHalfWidth(x, scenario);
  if (x >= -2120 && x <= 1450 && Math.abs(z - cz) < hw + 3.5) return { ok: false };

  if (mountainLakeNormalizedDist(x, z, scenario.id) < 1.08) return { ok: false };
  if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) return { ok: false };

  const { y, slope } = sampleMacroTerrainMeshY(x, z, scenario);
  if (!Number.isFinite(y) || y < minElevationM || y > maxElevationM || slope > maxSlope) {
    return { ok: false };
  }
  return { ok: true, y, slope };
}

// Deterministic 1,000 Daraxt 1 (Oak) + 1,000 Daraxt 2 (Pine) at 1.5x scale across entire dry landmass
export function generateHeroWorldTrees(scenario: ScenarioDefinition): HeroWorldTree[] {
  const out: HeroWorldTree[] = [];

  const sampleZoneCoords = (rng: () => number, mode: number): [number, number] => {
    if (mode === 0) {
      // Coastal plain & valley hills (-1800 .. +680)
      const z = -3100 + rng() * 6200;
      const coastX = macroCoastlineX(z, scenario.id);
      const x = -1800 + rng() * Math.max(400, coastX - 35 - -1800);
      return [x, z];
    }
    if (mode === 1) {
      // Mid-valley river slopes & canyon flanks (-2600 .. +200)
      const x = -2600 + rng() * 2800;
      const cz = macroRiverCenterZ(x, scenario.id);
      const side = rng() < 0.5 ? 1 : -1;
      const z = cz + side * (25 + Math.pow(rng(), 1.15) * 2600);
      return [x, z];
    }
    // Broad mountain slopes, lake amphitheater & upper ridge meadows (-5400 .. +400)
    const x = -5400 + rng() * 5800;
    const z = -3400 + rng() * 6800;
    return [x, z];
  };

  // 1. Daraxt 1 (Oak) - 1,000 trees at 1.5x scale
  const oakRng = createRng(71201);
  let oakPlaced = 0;
  for (let attempt = 0; attempt < 90000 && oakPlaced < HERO_TREES_PER_SPECIES; attempt++) {
    const mode = attempt % 4 === 0 ? 0 : attempt % 4 === 1 ? 1 : 2;
    const [x, z] = sampleZoneCoords(oakRng, mode);
    const site = isValidDryTreeSite(x, z, scenario, 1.0, 2150, 0.54);
    if (!site.ok) continue;

    const s = 1.5 * 1.35 * (0.82 + oakRng() * 0.46);
    out.push({
      species: 'oak',
      x,
      y: site.y - 0.14,
      z,
      scale: s,
      rotX: (oakRng() - 0.5) * 0.06,
      rotY: oakRng() * Math.PI * 2,
      rotZ: (oakRng() - 0.5) * 0.06,
      tintR: 0.40 + (oakRng() - 0.5) * 0.08,
      tintG: 0.66 + (oakRng() - 0.5) * 0.12,
      tintB: 0.32 + (oakRng() - 0.5) * 0.08,
    });
    oakPlaced++;
  }

  // 2. Daraxt 2 (Alpine Pine) - 1,000 trees at 1.5x scale
  const pineRng = createRng(94503);
  let pinePlaced = 0;
  for (let attempt = 0; attempt < 90000 && pinePlaced < HERO_TREES_PER_SPECIES; attempt++) {
    const mode = attempt % 5 === 0 ? 1 : 2;
    const [x, z] = sampleZoneCoords(pineRng, mode);
    const site = isValidDryTreeSite(x, z, scenario, 2.0, 2950, 0.58);
    if (!site.ok) continue;

    const s = 1.5 * 1.45 * (0.80 + pineRng() * 0.50);
    out.push({
      species: 'pine',
      x,
      y: site.y - 0.16,
      z,
      scale: s,
      rotX: (pineRng() - 0.5) * 0.05,
      rotY: pineRng() * Math.PI * 2,
      rotZ: (pineRng() - 0.5) * 0.05,
      tintR: 0.26 + (pineRng() - 0.5) * 0.06,
      tintG: 0.50 + (pineRng() - 0.5) * 0.10,
      tintB: 0.34 + (pineRng() - 0.5) * 0.06,
    });
    pinePlaced++;
  }

  return out;
}

// ============================================================================
// Generate deterministic 100x basin-wide 80-species vegetation plan across all zones
// ============================================================================
export function generateBasinVegetationPlan(
  scenario: ScenarioDefinition
): BasinVegetationPlan {
  const rng = createRng(
    scenario.id === 'mountain_flash'
      ? 903141
      : scenario.id === 'urban_flood'
        ? 502718
        : scenario.id === 'dam_reservoir'
          ? 304912
          : scenario.id === 'coastal_island_surge'
            ? 714209
            : 108888
  );

  const countsBySpecies: Record<VegetationSpecies, number> = {
    fluffy_oak: 0,
    fluffy_alder: 0,
    mountain_pine: 0,
    fluffy_shrub: 0,
    bamboo: 0,
    meadow_grass: 0,
    shore_reed: 0,
  };
  const countsBySpeciesId = new Array<number>(BOTANICAL_SPECIES_CATALOG.length).fill(0);
  const climateBreakdown: Record<BotanicalSpecies['climateZone'], number> = {
    tropical: 0,
    subtropical: 0,
    temperate: 0,
    boreal: 0,
    subalpine: 0,
    alpine: 0,
    riparian: 0,
    coastal: 0,
  };

  const { minX, maxX, minZ, maxZ } = scenario.macroBounds;
  const chunkSize = 680;
  const cols = Math.ceil((maxX - minX) / chunkSize);
  const rows = Math.ceil((maxZ - minZ) / chunkSize);

  interface Bucket {
    id: number;
    cx: number;
    cz: number;
    radius: number;
    isInnerCorridor: boolean;
    woody: number[];
    grass: number[];
    reed: number[];
  }

  const buckets: Bucket[] = [];
  for (let rz = 0; rz < 3; rz++) {
    for (let rx = 0; rx < 3; rx++) {
      const cx = -90 + rx * 90;
      const cz = -70 + rz * 70;
      buckets.push({
        id: buckets.length,
        cx,
        cz,
        radius: 65,
        isInnerCorridor: true,
        woody: [],
        grass: [],
        reed: [],
      });
    }
  }
  const macroOffset = buckets.length;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = minX + (c + 0.5) * chunkSize;
      const cz = minZ + (r + 0.5) * chunkSize;
      buckets.push({
        id: buckets.length,
        cx,
        cz,
        radius: chunkSize * 0.72,
        isInnerCorridor: false,
        woody: [],
        grass: [],
        reed: [],
      });
    }
  }

  const getBucket = (x: number, z: number): Bucket => {
    if (x >= -135 && x <= 135 && z >= -135 && z <= 135) {
      const rx = Math.max(0, Math.min(2, Math.floor((x + 135) / 90)));
      const rz = Math.max(0, Math.min(2, Math.floor((z + 135) / 90)));
      return buckets[rz * 3 + rx];
    }
    const c = Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / chunkSize)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / chunkSize)));
    return buckets[macroOffset + r * cols + c];
  };

  // Push botanical species directly with true linear RGB tints + natural individual jitter
  const pushBotanical = (
    bot: BotanicalSpecies,
    x: number,
    y: number,
    z: number,
    scale: number,
    rotY: number
  ) => {
    const b = getBucket(x, z);
    const morphCode = botanicalToArchetypeCode(bot);
    const spBucket = botanicalToSpeciesName(bot);
    const lumVar = 0.88 + rng() * 0.24;
    const r = Math.max(0.12, Math.min(1.0, bot.tintR * lumVar + (rng() - 0.5) * 0.05));
    const g = Math.max(0.12, Math.min(1.0, bot.tintG * lumVar + (rng() - 0.5) * 0.05));
    const bl = Math.max(0.1, Math.min(1.0, bot.tintB * lumVar + (rng() - 0.5) * 0.05));

    b.woody.push(x, y, z, scale, rotY, morphCode, r, g, bl, bot.id);
    countsBySpecies[spBucket]++;
    countsBySpeciesId[bot.id]++;
    climateBreakdown[bot.climateZone]++;
  };

  // Helper to compute realistic individual tree scale variation (young saplings to tall mature giants)
  const variedScale = (bot: BotanicalSpecies, y: number): number => {
    const altStunt = y > 2200 ? Math.max(0.45, 1 - (y - 2200) / 2400) : 1.0;
    const sizeVariation = 0.68 + rng() * 0.68; // 0.68x .. 1.36x varied heights
    return Math.max(0.28, bot.baseScale * altStunt * sizeVariation);
  };

  // -------------------------------------------------------------------------
  // 1. Dense SAR Corridor Guarantee (Foreground oaks, willows, palms, bamboo, shrubs)
  // -------------------------------------------------------------------------
  const sarWoodyTarget = 290;
  let sarWoody = 0;
  for (let i = 0; i < 1800 && sarWoody < sarWoodyTarget; i++) {
    const x = -125 + rng() * 250;
    const side = i % 2 === 0 ? 1 : -1;
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const dist = 5.0 + Math.pow(rng(), 1.32) * 72;
    const z = cz + side * (hw + dist);
    if (!isClearOfSarStructures(x, z, scenario)) continue;
    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;
    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 0.65 || slope > 0.72) continue;

    const bot = pickBotanicalSpecies(y, slope, dist, rng(), x);
    if (!bot) continue;
    pushBotanical(bot, x, y - 0.12, z, variedScale(bot, y), rng() * Math.PI * 2);
    sarWoody++;
  }

  // -------------------------------------------------------------------------
  // 2A. Tropical & Subtropical Coastal Plain + Estuary Oasis (0m .. 380m)
  // -------------------------------------------------------------------------
  const tropicalTarget = 7800;
  let tropicalPlaced = 0;
  for (let i = 0; i < 110000 && tropicalPlaced < tropicalTarget; i++) {
    const z = -4250 + rng() * 8500;
    const coastX = macroCoastlineX(z, scenario.id);
    const x = coastX - 1150 + rng() * 1130;
    if (x > coastX - 20) continue;
    if (Math.abs(x) < 115 && Math.abs(z) < 130) continue;
    if (isInsideDamClearance(x, z, scenario)) continue;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) continue;

    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;
    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 0.55 || y > 380 || slope > 0.62) continue;

    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const distFromBank = Math.max(0, Math.abs(z - cz) - hw);

    const grove = forestGroveMask(x, z);
    if (rng() > 0.32 + grove * 0.68) continue;

    const bot = pickBotanicalSpecies(y, slope, distFromBank, rng(), x);
    if (!bot) continue;
    pushBotanical(bot, x, y - 0.14, z, variedScale(bot, y), rng() * Math.PI * 2);
    tropicalPlaced++;
  }

  // -------------------------------------------------------------------------
  // 2B. Boreal & Subalpine Cold-Climate Conifer Forest Belt (350m .. 2950m)
  // -------------------------------------------------------------------------
  const targetPineTotal = 23500;
  for (let i = 0; i < 210000 && countsBySpecies.mountain_pine < targetPineTotal; i++) {
    const x = -8600 + rng() * 8100;
    const z = -4350 + rng() * 8700;
    if (Math.abs(x) < 115 && Math.abs(z) < 130) continue;
    if (isInsideDamClearance(x, z, scenario)) continue;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) continue;
    if (x > macroCoastlineX(z, scenario.id) - 20) continue;
    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;

    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 240 || y > 2950 || slope > 0.78) continue;

    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const distFromBank = Math.max(0, Math.abs(z - cz) - hw);

    const grove = forestGroveMask(x, z);
    if (rng() > 0.36 + grove * 0.64) continue;

    const bot = pickBotanicalSpecies(y, slope, distFromBank, rng(), x);
    if (!bot) continue;
    pushBotanical(bot, x, y - 0.18, z, variedScale(bot, y), rng() * Math.PI * 2);
  }

  // -------------------------------------------------------------------------
  // 2C. High Alpine Tundra, Krummholz & Cold Ridge Flora (1800m .. 4050m)
  // -------------------------------------------------------------------------
  const alpineTarget = 8500;
  let alpinePlaced = 0;
  for (let i = 0; i < 110000 && alpinePlaced < alpineTarget; i++) {
    const x = -9200 + rng() * 6200;
    const z = -4300 + rng() * 8600;
    if (isInsideDamClearance(x, z, scenario)) continue;
    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;

    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 1650 || y > 3950 || slope > 0.82) continue;

    const bot = pickBotanicalSpecies(y, slope, 200, rng(), x);
    if (!bot) continue;
    pushBotanical(bot, x, y - 0.1, z, variedScale(bot, y), rng() * Math.PI * 2);
    alpinePlaced++;
  }

  // -------------------------------------------------------------------------
  // 2D. Temperate Valley, Riparian Corridor & Alpine Lake Shore Flora (>= 60,000 woody total)
  // -------------------------------------------------------------------------
  const targetWoodyTotal = 61000;
  let totalWoody = sarWoody + tropicalPlaced + countsBySpecies.mountain_pine + alpinePlaced;
  for (let i = 0; i < 230000 && totalWoody < targetWoodyTotal; i++) {
    let x: number;
    let z: number;
    const mode = i % 5;
    if (mode === 0) {
      x = -2200 + rng() * 2900;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      const side = rng() < 0.5 ? 1 : -1;
      z = cz + side * (hw + 2.5 + Math.pow(rng(), 1.55) * 460);
    } else if (mode === 1) {
      const ang = rng() * Math.PI * 2;
      const r = 460 + rng() * 650;
      x = MOUNTAIN_LAKE_CENTER_X + Math.cos(ang) * r * 1.15;
      z = MOUNTAIN_LAKE_CENTER_Z + Math.sin(ang) * r * 0.95;
    } else {
      x = -7600 + rng() * 8300;
      z = -4300 + rng() * 8600;
    }

    if (Math.abs(x) < 115 && Math.abs(z) < 130) continue;
    if (isInsideDamClearance(x, z, scenario)) continue;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) continue;
    if (x > macroCoastlineX(z, scenario.id) - 20) continue;
    if (mountainLakeNormalizedDist(x, z, scenario.id) < 1.06) continue;
    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;

    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 0.55 || y > 2650 || slope > 0.76) continue;

    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const distFromBank = Math.max(0, Math.abs(z - cz) - hw);

    const grove = forestGroveMask(x, z);
    const groveAccept = distFromBank < 40 || mode === 1 ? 0.92 : 0.34 + grove * 0.66;
    if (rng() > groveAccept) continue;

    const bot = pickBotanicalSpecies(y, slope, distFromBank, rng(), x);
    if (!bot) continue;
    pushBotanical(bot, x, y - 0.15, z, variedScale(bot, y), rng() * Math.PI * 2);
    totalWoody++;
  }

  // -------------------------------------------------------------------------
  // 3. Full-Map Meadow Grass & Alpine Pasture Carpet (>= 345,000 instances)
  // -------------------------------------------------------------------------
  const targetGrassTotal = 345000;
  for (let i = 0; i < 1350000 && countsBySpecies.meadow_grass < targetGrassTotal; i++) {
    let x: number;
    let z: number;
    if (i < 18000) {
      x = -125 + rng() * 250;
      const side = i % 2 === 0 ? 1 : -1;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      z = cz + side * (hw + 0.9 + rng() * 82);
      if (!isClearOfSarStructures(x, z, scenario)) continue;
    } else if (i % 3 === 0) {
      x = -3600 + rng() * 4320;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      const side = rng() < 0.5 ? 1 : -1;
      z = cz + side * (hw + 1.5 + rng() * 1450);
    } else {
      x = -6200 + rng() * 6950;
      z = -4250 + rng() * 8500;
    }

    if (isInsideDamClearance(x, z, scenario)) continue;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) continue;
    if (x > macroCoastlineX(z, scenario.id) - 8) continue;
    if (sampleHydrologyWaterAt(x, z, scenario).kind !== null) continue;
    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (y < 0.35 || y > 2850 || slope > 0.54) continue;

    const b = getBucket(x, z);
    const altFade = y > 1800 ? 1 - smoothstep(1800, 2850, y) * 0.45 : 1;
    const s = (0.88 + rng() * 0.98) * altFade;
    const tint = 0.72 + rng() * 0.36;
    b.grass.push(x, y - 0.04, z, s, rng() * Math.PI * 2, tint);
    countsBySpecies.meadow_grass++;
  }

  // -------------------------------------------------------------------------
  // 4. Widened Riverbank & Mountain Lake Littoral Reeds / Qamish (>= 24,500)
  //    Strictly kept on widened banks & upstream lake shore (zero reeds inside channel or on ocean coast)
  // -------------------------------------------------------------------------
  const targetReedTotal = 25200;
  const stationZ = macroRiverCenterZ(-35, scenario.id) + macroRiverHalfWidth(-35, scenario) + 3.2;

  for (let i = 0; i < 260000 && countsBySpecies.shore_reed < targetReedTotal; i++) {
    let x: number;
    let z: number;
    let isLakeShore = false;
    let refWaterY = 0;

    if (i < 4200) {
      // Widened SAR river corridor bank edges
      x = -140 + rng() * 280;
      const side = i % 2 === 0 ? 1 : -1;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      z = cz + side * (hw + 0.65 + rng() * 8.5);
      if (x > -45 && x < -27 && z > stationZ - 4.8 && z < stationZ + 7.2) {
        continue;
      }
      refWaterY = 0.25;
    } else if (i % 5 === 0) {
      // Mountain Lake (Muzlik Ko'li) littoral sedges & reeds
      const ang = rng() * Math.PI * 2;
      x = MOUNTAIN_LAKE_CENTER_X + Math.cos(ang) * (310 + (rng() - 0.5) * 90);
      z = MOUNTAIN_LAKE_CENTER_Z + Math.sin(ang) * (205 + (rng() - 0.5) * 70);
      isLakeShore = true;
      refWaterY = MOUNTAIN_LAKE_SURFACE_Y;
    } else {
      // Widened upper & lower river corridor floodplain margins
      x = -1450 + rng() * 2050;
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      const side = rng() < 0.5 ? 1 : -1;
      z = cz + side * (hw + 0.8 + Math.pow(rng(), 1.35) * 32.0);
      refWaterY = x < -195 ? 0 : 0.25;
    }

    // STRICT: Never spawn on the ocean coast / seashore or inside dam clearance!
    const coastX = macroCoastlineX(z, scenario.id);
    if (x > coastX - 180) continue;
    if (isInsideDamClearance(x, z, scenario)) continue;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) continue;

    if (!isLakeShore) {
      const cz = macroRiverCenterZ(x, scenario.id);
      const hw = macroRiverHalfWidth(x, scenario);
      if (Math.abs(z - cz) < hw + 0.45) continue;
    }

    const { y, slope } = sampleExactTerrainHeightAndSlope(x, z, scenario);
    if (isLakeShore) {
      if (
        mountainLakeNormalizedDist(x, z, scenario.id) < 0.96 ||
        y < MOUNTAIN_LAKE_SURFACE_Y - 0.8 ||
        y > MOUNTAIN_LAKE_SURFACE_Y + 5.5 ||
        slope > 0.65
      ) {
        continue;
      }
    } else {
      if (x < -195) {
        // Upper gorge banks follow upperRiverSurfaceY
        const distBank = Math.abs(z - macroRiverCenterZ(x, scenario.id)) - macroRiverHalfWidth(x, scenario);
        if (distBank < 0.5 || y < 1.0 || slope > 0.58) continue;
      } else {
        if (y < refWaterY || y > refWaterY + 3.8 || slope > 0.52) continue;
      }
    }

    const b = getBucket(x, z);
    b.reed.push(x, y - 0.06, z, 0.8 + rng() * 0.72, rng() * Math.PI * 2);
    countsBySpecies.shore_reed++;
    countsBySpeciesId[70]++;
  }

  const chunks: VegetationChunk[] = [];
  for (const b of buckets) {
    if (b.woody.length === 0 && b.grass.length === 0 && b.reed.length === 0) continue;
    chunks.push({
      id: b.id,
      cx: b.cx,
      cz: b.cz,
      radius: b.radius,
      isInnerCorridor: b.isInnerCorridor,
      woodyCount: b.woody.length / WOODY_STRIDE,
      woodyData: new Float32Array(b.woody),
      grassCount: b.grass.length / 6,
      grassData: new Float32Array(b.grass),
      reedCount: b.reed.length / 5,
      reedData: new Float32Array(b.reed),
    });
  }

  const treesAndShrubsTotal =
    countsBySpecies.fluffy_oak +
    countsBySpecies.fluffy_alder +
    countsBySpecies.mountain_pine +
    countsBySpecies.fluffy_shrub +
    countsBySpecies.bamboo;
  const groundFloraTotal = countsBySpecies.meadow_grass + countsBySpecies.shore_reed;
  const distinctSpeciesCount = countsBySpeciesId.filter((c) => c > 0).length;

  return {
    chunks,
    countsBySpecies,
    countsBySpeciesId,
    distinctSpeciesCount,
    climateBreakdown,
    treesAndShrubsTotal,
    groundFloraTotal,
    grandTotal: treesAndShrubsTotal + groundFloraTotal,
  };
}
