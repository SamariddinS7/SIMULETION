import {
  findHighestMacroPeak,
  getGlacialDamInfo,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from '@/lib/sim/hydrology';
import { ScenarioDefinition } from '@/lib/sim/types';

export type WorldLocationId =
  | 'usv'
  | 'drone'
  | 'dam'
  | 'lake'
  | 'lake_shore'
  | 'rescue_station'
  | 'river_sar'
  | 'river_bank_north'
  | 'river_bank_south'
  | 'confluence'
  | 'downstream_valley'
  | 'upstream_gorge'
  | 'comm_tower'
  | 'mountain_peak'
  | 'custom';

export interface LibraryModelMeta {
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface PlacedModelInstance {
  instanceId: string;
  modelId: string;
  modelName: string;
  locationId: WorldLocationId;
  locationLabel: string;
  x: number;
  y: number;
  z: number;
  targetSizeM: number;
  scaleMultiplier: number;
  rotationDeg: number;
  replaceDam: boolean;
  replaceUsv?: boolean;
  replaceDrone?: boolean;
  placedAt: number;
}

export type AiPlacementAction =
  | {
      type: 'place_model';
      instance: PlacedModelInstance;
    }
  | {
      type: 'remove_model';
      instanceId?: string;
      modelId?: string;
      modelName?: string;
      removeAll?: boolean;
    }
  | {
      type: 'focus_camera';
      x: number;
      z: number;
      label: string;
    };

export interface WorldLocationPreset {
  id: Exclude<WorldLocationId, 'custom'>;
  labelUz: string;
  labelEn: string;
  defaultTargetSizeM: number;
  defaultReplaceDam: boolean;
  defaultReplaceUsv?: boolean;
  defaultReplaceDrone?: boolean;
  description: string;
}

export const WORLD_LOCATION_PRESETS: WorldLocationPreset[] = [
  {
    id: 'usv',
    labelUz: "USV Qutqaruv Kemasi o'rniga (Avtonom Kema)",
    labelEn: 'Autonomous Rescue USV Replacement',
    defaultTargetSizeM: 3.9,
    defaultReplaceDam: false,
    defaultReplaceUsv: true,
    description:
      "Asosiy avtonom USV kemasi o'rniga ishlaydi; to'lqin, shamol, kamera, uyg'onish izi va qutqaruv yo'lini to'liq saqlaydi.",
  },
  {
    id: 'drone',
    labelUz: "SAR Droni o'rniga (Avtonom Uchuvchi Dron)",
    labelEn: 'Autonomous SAR Drone Replacement',
    defaultTargetSizeM: 2.8,
    defaultReplaceDam: false,
    defaultReplaceDrone: true,
    description:
      "Asosiy qidiruv-qutqaruv droni o'rniga uchadi; gimbal kamera, termal skaner va parvoz marshrutini to'liq saqlaydi.",
  },
  {
    id: 'dam',
    labelUz: "To'g'on o'rni (Muzlik ko'li chiqishi)",
    labelEn: 'Glacial Dam Site',
    defaultTargetSizeM: 380,
    defaultReplaceDam: true,
    description: "Asosiy to'g'on o'rni (-2080m); standart to'g'onni almashtiradi.",
  },
  {
    id: 'lake_shore',
    labelUz: "Muzlik ko'li qirg'og'i",
    labelEn: 'Glacial Lake Shore',
    defaultTargetSizeM: 85,
    defaultReplaceDam: false,
    description: "Muzlik ko'li shimoliy-sharqiy qirg'og'i (-2420m).",
  },
  {
    id: 'lake',
    labelUz: "Muzlik ko'li markazi (Suv yuzasi)",
    labelEn: 'Glacial Lake Surface',
    defaultTargetSizeM: 75,
    defaultReplaceDam: false,
    description: "Muzlik ko'li suv sathi markazi (-2580m).",
  },

  {
    id: 'rescue_station',
    labelUz: 'Qutqaruv stansiyasi yonida',
    labelEn: 'Near Rescue Station',
    defaultTargetSizeM: 28,
    defaultReplaceDam: false,
    description: "SAR qutqaruv bazasi yonidagi daryo bo'yi (-35m).",
  },
  {
    id: 'river_sar',
    labelUz: 'Daryo markazi (SAR hududi)',
    labelEn: 'SAR River Center',
    defaultTargetSizeM: 24,
    defaultReplaceDam: false,
    description: 'Asosiy daryo markazi (0m, 0m).',
  },
  {
    id: 'river_bank_north',
    labelUz: "Shimoliy daryo qirg'og'i",
    labelEn: 'North River Bank',
    defaultTargetSizeM: 30,
    defaultReplaceDam: false,
    description: "SAR hududi shimoliy qirg'og'i.",
  },
  {
    id: 'river_bank_south',
    labelUz: "Janubiy daryo qirg'og'i",
    labelEn: 'South River Bank',
    defaultTargetSizeM: 30,
    defaultReplaceDam: false,
    description: "SAR hududi janubiy qirg'og'i.",
  },
  {
    id: 'confluence',
    labelUz: "Daryo–Dengiz qo'shilishi (Sohil)",
    labelEn: 'River–Ocean Confluence',
    defaultTargetSizeM: 90,
    defaultReplaceDam: false,
    description: 'Daryoning dengizga quyilish sohili (+760m).',
  },
  {
    id: 'downstream_valley',
    labelUz: "Quyi vodiy qirg'og'i",
    labelEn: 'Downstream Valley Bank',
    defaultTargetSizeM: 65,
    defaultReplaceDam: false,
    description: "To'g'ondan pastdagi keng vodiy (-950m).",
  },
  {
    id: 'upstream_gorge',
    labelUz: 'Yuqori dara',
    labelEn: 'Upper Mountain Gorge',
    defaultTargetSizeM: 60,
    defaultReplaceDam: false,
    description: "To'g'ondan quyi tog' darasi (-1750m).",
  },
  {
    id: 'comm_tower',
    labelUz: 'Aloqa minorasi (1500 m yuqorida, daryodan 20 m)',
    labelEn: 'Communications Tower (-1500m, 20m off river)',
    defaultTargetSizeM: 32,
    defaultReplaceDam: false,
    description: "1500 m yuqorida daryo chetidan 20 m uzoqlikdagi quruq qirg'oq (-1500m).",
  },
  {
    id: 'mountain_peak',
    labelUz: "Tog' cho'qqisi",
    labelEn: 'Alpine Summit Peak',
    defaultTargetSizeM: 120,
    defaultReplaceDam: false,
    description: "Eng baland tog' cho'qqisi hududi.",
  },
];

export interface ResolvedWorldPlacement {
  locationId: WorldLocationId;
  locationLabel: string;
  x: number;
  y: number;
  z: number;
  defaultTargetSizeM: number;
  defaultReplaceDam: boolean;
  defaultReplaceUsv: boolean;
  defaultReplaceDrone?: boolean;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’`ʻʼ-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findLibraryModelByName<T extends Pick<LibraryModelMeta, 'id' | 'name' | 'fileName'>>(
  models: T[],
  query: string
): T | null {
  const qNorm = normalizeText(query);
  if (!qNorm || models.length === 0) return null;

  for (const m of models) {
    const mName = normalizeText(m.name);
    const mFile = normalizeText(m.fileName.replace(/\.(glb|gltf)$/i, ''));
    if (mName === qNorm || mFile === qNorm) return m;
  }

  let bestMatch: T | null = null;
  let bestScore = 0;
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 2);

  for (const m of models) {
    const mName = normalizeText(m.name);
    const mFile = normalizeText(m.fileName.replace(/\.(glb|gltf)$/i, ''));
    let score = 0;

    if (mName.includes(qNorm) || qNorm.includes(mName)) score += 100;
    if (mFile.includes(qNorm) || qNorm.includes(mFile)) score += 80;

    for (const tok of qTokens) {
      if (mName.includes(tok)) score += 25;
      if (mFile.includes(tok)) score += 15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMatch = m;
    }
  }

  return bestScore > 0 ? bestMatch : null;
}

export function normalizeLocationId(locationInput: string): WorldLocationId {
  const n = normalizeText(locationInput);
  if (!n) return 'rescue_station';

  if (
    n === 'usv' ||
    n.includes('usv') ||
    n.includes('kema') ||
    n.includes('qayiq') ||
    n.includes('katamaran') ||
    n.includes('vessel') ||
    n.includes('boat')
  ) {
    return 'usv';
  }
  if (
    n === 'drone' ||
    n === 'dron' ||
    n.includes('dron') ||
    n.includes('uav') ||
    n.includes('quadcopter') ||
    n.includes('kvadrokopter')
  ) {
    return 'drone';
  }
  if (
    n === 'dam' ||
    n.includes('togon') ||
    n.includes('damba') ||
    n.includes('dam') ||
    n.includes('plotina')
  ) {
    return 'dam';
  }

  if (
    n === 'lake_shore' ||
    (n.includes('kol') && (n.includes('qirgo') || n.includes('sohil') || n.includes('chet'))) ||
    n.includes('lake shore')
  ) {
    return 'lake_shore';
  }
  if (n === 'lake' || n.includes('kol') || n.includes('lake') || n.includes('muzlik')) {
    return 'lake';
  }
  if (
    n === 'rescue_station' ||
    n.includes('qutqaruv') ||
    n.includes('stansiya') ||
    n.includes('baza') ||
    n.includes('rescue') ||
    n.includes('station')
  ) {
    return 'rescue_station';
  }
  if (
    n === 'confluence' ||
    n.includes('qoshilish') ||
    n.includes('dengiz') ||
    n.includes('okean') ||
    n.includes('sohil') ||
    n.includes('delta') ||
    n.includes('ocean') ||
    n.includes('confluence')
  ) {
    return 'confluence';
  }
  if (
    n === 'river_bank_north' ||
    (n.includes('shimol') && (n.includes('qirgo') || n.includes('bank') || n.includes('daryo')))
  ) {
    return 'river_bank_north';
  }
  if (
    n === 'river_bank_south' ||
    (n.includes('janub') && (n.includes('qirgo') || n.includes('bank') || n.includes('daryo')))
  ) {
    return 'river_bank_south';
  }
  if (
    n === 'comm_tower' ||
    n.includes('aloqa') ||
    n.includes('minora') ||
    n.includes('tower') ||
    n.includes('mast') ||
    n.includes('antenna') ||
    n.includes('1500')
  ) {
    return 'comm_tower';
  }
  if (n === 'downstream_valley' || n.includes('quyi') || n.includes('vodiy') || n.includes('valley')) {
    return 'downstream_valley';
  }
  if (n === 'upstream_gorge' || n.includes('yuqori') || n.includes('dara') || n.includes('gorge')) {
    return 'upstream_gorge';
  }
  if (n === 'mountain_peak' || n.includes('choqqi') || n.includes('tog') || n.includes('peak')) {
    return 'mountain_peak';
  }
  if (n === 'river_sar' || n.includes('daryo') || n.includes('river') || n.includes('markaz')) {
    return 'river_sar';
  }
  if (n === 'custom') return 'custom';
  return 'rescue_station';
}

export function resolveWorldPlacement(
  locationInput: string,
  scenario: ScenarioDefinition,
  customCoords?: { x?: number; z?: number; y?: number }
): ResolvedWorldPlacement {
  const hasCustomXZ =
    typeof customCoords?.x === 'number' &&
    Number.isFinite(customCoords.x) &&
    typeof customCoords?.z === 'number' &&
    Number.isFinite(customCoords.z);

  const locationId: WorldLocationId =
    locationInput === 'custom' || (hasCustomXZ && !locationInput)
      ? 'custom'
      : normalizeLocationId(locationInput);

  const damInfo = getGlacialDamInfo(scenario);
  const lakeInfo = getMountainLakeInfo(scenario);
  const confluence = getRiverConfluencePoint(scenario);
  const highestPeak = findHighestMacroPeak(scenario);

  if (locationId === 'custom' && hasCustomXZ) {
    const cx = customCoords!.x!;
    const cz = customCoords!.z!;
    const waterSample = sampleHydrologyWaterAt(cx, cz, scenario);
    const groundY = sampleMacroTerrainMeshY(cx, cz, scenario).y;
    const y =
      typeof customCoords?.y === 'number' && Number.isFinite(customCoords.y)
        ? customCoords.y
        : waterSample.kind !== null
          ? waterSample.surfaceY
          : Math.max(0, groundY);
    return {
      locationId: 'custom',
      locationLabel: `Maxsus nuqta (${Math.round(cx)}m, ${Math.round(cz)}m)`,
      x: cx,
      y,
      z: cz,
      defaultTargetSizeM: 35,
      defaultReplaceDam: false,
      defaultReplaceUsv: false,
    };
  }

  switch (locationId) {
    case 'usv': {
      return {
        locationId: 'usv',
        locationLabel: "Avtonom USV kemasi o'rnida",
        x: scenario.usvStart.x,
        y: 0,
        z: scenario.usvStart.z,
        defaultTargetSizeM: 3.9,
        defaultReplaceDam: false,
        defaultReplaceUsv: true,
        defaultReplaceDrone: false,
      };
    }
    case 'drone': {
      return {
        locationId: 'drone',
        locationLabel: "Avtonom SAR droni o'rnida",
        x: scenario.droneStart.x,
        y: scenario.droneStart.y,
        z: scenario.droneStart.z,
        defaultTargetSizeM: 2.8,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
        defaultReplaceDrone: true,
      };
    }
    case 'dam': {
      return {
        locationId: 'dam',
        locationLabel: "To'g'on o'rni",
        x: damInfo.x,
        y: damInfo.baseBedY,
        z: damInfo.z,
        defaultTargetSizeM: damInfo.widthM,
        defaultReplaceDam: true,
        defaultReplaceUsv: false,
      };
    }
    case 'lake': {
      return {
        locationId: 'lake',
        locationLabel: "Muzlik ko'li (Suv yuzasi)",
        x: lakeInfo.centerX,
        y: lakeInfo.surfaceY,
        z: lakeInfo.centerZ,
        defaultTargetSizeM: 75,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'lake_shore': {
      const lx = lakeInfo.centerX + 160;
      const lz = lakeInfo.centerZ - 210;
      const y = Math.max(lakeInfo.surfaceY, sampleMacroTerrainMeshY(lx, lz, scenario).y);
      return {
        locationId: 'lake_shore',
        locationLabel: "Muzlik ko'li qirg'og'i",
        x: lx,
        y,
        z: lz,
        defaultTargetSizeM: 85,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }

    case 'rescue_station': {
      const rx = -22;
      const rz = macroRiverCenterZ(rx, scenario.id) + macroRiverHalfWidth(rx, scenario) + 14;
      const y = Math.max(0.4, sampleMacroTerrainMeshY(rx, rz, scenario).y);
      return {
        locationId: 'rescue_station',
        locationLabel: 'Qutqaruv stansiyasi yonida',
        x: rx,
        y,
        z: rz,
        defaultTargetSizeM: 28,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'river_bank_north': {
      const rx = -10;
      const rz = macroRiverCenterZ(rx, scenario.id) - (scenario.riverHalfWidth + 12);
      const y = Math.max(0.4, sampleMacroTerrainMeshY(rx, rz, scenario).y);
      return {
        locationId: 'river_bank_north',
        locationLabel: "Shimoliy daryo qirg'og'i",
        x: rx,
        y,
        z: rz,
        defaultTargetSizeM: 30,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'river_bank_south': {
      const rx = 14;
      const rz = macroRiverCenterZ(rx, scenario.id) + (scenario.riverHalfWidth + 12);
      const y = Math.max(0.4, sampleMacroTerrainMeshY(rx, rz, scenario).y);
      return {
        locationId: 'river_bank_south',
        locationLabel: "Janubiy daryo qirg'og'i",
        x: rx,
        y,
        z: rz,
        defaultTargetSizeM: 30,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'confluence': {
      const cx = confluence.coastX - 30;
      const cz = confluence.z + Math.min(80, confluence.estuaryHalfWidthM * 0.45);
      const waterSample = sampleHydrologyWaterAt(cx, cz, scenario);
      const y =
        waterSample.kind !== null
          ? waterSample.surfaceY
          : Math.max(0.2, sampleMacroTerrainMeshY(cx, cz, scenario).y);
      return {
        locationId: 'confluence',
        locationLabel: "Daryo–Dengiz qo'shilishi",
        x: cx,
        y,
        z: cz,
        defaultTargetSizeM: 90,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'downstream_valley': {
      const dx = -950;
      const dz = macroRiverCenterZ(dx, scenario.id) - 75;
      const y = Math.max(0, sampleMacroTerrainMeshY(dx, dz, scenario).y);
      return {
        locationId: 'downstream_valley',
        locationLabel: "Quyi vodiy qirg'og'i",
        x: dx,
        y,
        z: dz,
        defaultTargetSizeM: 65,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'upstream_gorge': {
      const ux = -1750;
      const uz = macroRiverCenterZ(ux, scenario.id) + 85;
      const y = Math.max(0, sampleMacroTerrainMeshY(ux, uz, scenario).y);
      return {
        locationId: 'upstream_gorge',
        locationLabel: 'Yuqori dara',
        x: ux,
        y,
        z: uz,
        defaultTargetSizeM: 60,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'comm_tower': {
      const tx = -1500;
      const tz =
        macroRiverCenterZ(tx, scenario.id) +
        macroRiverHalfWidth(tx, scenario) +
        20;
      const y = sampleMacroTerrainMeshY(tx, tz, scenario).y;
      return {
        locationId: 'comm_tower',
        locationLabel: 'Aloqa minorasi (-1500m, daryodan 20m)',
        x: tx,
        y,
        z: tz,
        defaultTargetSizeM: 32,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
        defaultReplaceDrone: false,
      };
    }
    case 'mountain_peak': {
      const px = highestPeak.x;
      const pz = highestPeak.z;
      const y = Math.max(0, sampleMacroTerrainMeshY(px, pz, scenario).y);
      return {
        locationId: 'mountain_peak',
        locationLabel: "Tog' cho'qqisi",
        x: px,
        y,
        z: pz,
        defaultTargetSizeM: 120,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
    case 'river_sar':
    default: {
      const rx = 0;
      const rz = macroRiverCenterZ(rx, scenario.id);
      return {
        locationId: 'river_sar',
        locationLabel: 'Daryo markazi (SAR)',
        x: rx,
        y: 0,
        z: rz,
        defaultTargetSizeM: 24,
        defaultReplaceDam: false,
        defaultReplaceUsv: false,
      };
    }
  }
}

export interface BoundingBoxSummary {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface ComputedTransform {
  uniformScale: number;
  positionX: number;
  positionY: number;
  positionZ: number;
  rotationYRad: number;
}

export function computeModelPlacementTransform(
  bbox: BoundingBoxSummary,
  targetSizeM: number,
  anchorPos: { x: number; y: number; z: number },
  scaleMultiplier = 1,
  rotationDeg = 0,
  waterSurfaceY?: number | null
): ComputedTransform {
  const sizeX = Math.max(1e-4, bbox.maxX - bbox.minX);
  const sizeY = Math.max(1e-4, bbox.maxY - bbox.minY);
  const sizeZ = Math.max(1e-4, bbox.maxZ - bbox.minZ);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ);

  const clampedTarget = Math.max(1, targetSizeM) * Math.max(0.1, Math.min(20, scaleMultiplier));
  const uniformScale = clampedTarget / maxSpan;

  const centerX = (bbox.minX + bbox.maxX) * 0.5;
  const centerZ = (bbox.minZ + bbox.maxZ) * 0.5;
  const rotationYRad = (rotationDeg * Math.PI) / 180;

  const cosR = Math.cos(rotationYRad);
  const sinR = Math.sin(rotationYRad);
  const offsetX = centerX * uniformScale;
  const offsetZ = centerZ * uniformScale;
  const rotatedCenterX = offsetX * cosR + offsetZ * sinR;
  const rotatedCenterZ = -offsetX * sinR + offsetZ * cosR;

  const worldHeight = sizeY * uniformScale;

  // When model is placed in water: 25% of its total height must be submerged below the water surface.
  // Model bottom in world coordinates = waterSurfaceY - 0.25 * worldHeight.
  // Model top in world coordinates = waterSurfaceY + 0.75 * worldHeight.
  // Since model bottom is (positionY + bbox.minY * uniformScale):
  // positionY = (waterSurfaceY - 0.25 * worldHeight) - bbox.minY * uniformScale.
  // On dry land: model bottom is placed flush on anchorPos.y (zero tilt, strictly upright).
  const positionY =
    typeof waterSurfaceY === 'number' && Number.isFinite(waterSurfaceY)
      ? waterSurfaceY - 0.25 * worldHeight - bbox.minY * uniformScale
      : anchorPos.y - bbox.minY * uniformScale;

  return {
    uniformScale,
    positionX: anchorPos.x - rotatedCenterX,
    positionY,
    positionZ: anchorPos.z - rotatedCenterZ,
    rotationYRad,
  };
}

const TOWER_NAME_PATTERN = /aloqa|minora|tower|mast|antenna|relay/i;
const WATER_PRESET_IDS = new Set<WorldLocationId>(['river_sar', 'lake', 'confluence']);

export function migratePlacedModelsToSafeLocations(
  placed: PlacedModelInstance[],
  scenario: ScenarioDefinition
): { items: PlacedModelInstance[]; changed: boolean } {
  let changed = false;
  const items = placed.map((item) => {
    if (item.replaceUsv || item.replaceDrone || item.replaceDam) {
      return item;
    }

    const isTower =
      item.locationId === 'comm_tower' ||
      TOWER_NAME_PATTERN.test(item.modelName);

    if (isTower) {
      const targetX = -1500;
      const czAtOld = macroRiverCenterZ(item.x, scenario.id);
      const bankSide = item.z < czAtOld ? -1 : 1;
      const targetZ =
        macroRiverCenterZ(targetX, scenario.id) +
        bankSide * (macroRiverHalfWidth(targetX, scenario) + 20);
      const targetY = sampleMacroTerrainMeshY(targetX, targetZ, scenario).y;

      const needsRelocate =
        item.x > -1400 ||
        sampleHydrologyWaterAt(item.x, item.z, scenario).kind !== null ||
        item.locationId !== 'comm_tower' ||
        Math.abs(item.x - targetX) > 2 ||
        Math.abs(item.z - targetZ) > 2;

      if (needsRelocate) {
        changed = true;
        return {
          ...item,
          locationId: 'comm_tower' as WorldLocationId,
          locationLabel: 'Aloqa minorasi (-1500m, daryodan 20m)',
          x: Number(targetX.toFixed(2)),
          y: Number(targetY.toFixed(2)),
          z: Number(targetZ.toFixed(2)),
        };
      }
      return item;
    }

    if (!WATER_PRESET_IDS.has(item.locationId)) {
      const waterHere = sampleHydrologyWaterAt(item.x, item.z, scenario);
      if (waterHere.kind !== null) {
        const cz = macroRiverCenterZ(item.x, scenario.id);
        const bankSide = item.z < cz ? -1 : 1;
        const safeZ = cz + bankSide * (macroRiverHalfWidth(item.x, scenario) + 16);
        const safeY = Math.max(0.4, sampleMacroTerrainMeshY(item.x, safeZ, scenario).y);
        changed = true;
        return {
          ...item,
          z: Number(safeZ.toFixed(2)),
          y: Number(safeY.toFixed(2)),
        };
      }
    }

    return item;
  });

  return { items, changed };
}
