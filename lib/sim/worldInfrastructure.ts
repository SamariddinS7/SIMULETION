import {
  getCoastalIslands,
  getTownTerracePlan,
  isPointInPolygonXZ,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
  sampleSteppedTownGrade,
  SOIL_BELOW_ASPHALT_M,
  TOWN_TERRACE_COL_XS,
  TownBlockTerrace,
} from './hydrology';
import { ScenarioDefinition, ScenarioId, Vec2 } from './types';

export type BuildingKind =
  // Residential (8)
  | 'apartment_mid'
  | 'apartment_tall'
  | 'residential_tower'
  | 'balcony_block'
  | 'courtyard_house'
  | 'arched_brick_home'
  | 'terraced_villa'
  | 'town_dormitory'
  // Commercial & Hospitality (7)
  | 'market_hall'
  | 'chorsu_bazaar'
  | 'shop_corner'
  | 'shopping_mall'
  | 'choyxona'
  | 'restaurant_cafe'
  | 'boutique_hotel'
  // Civic & Cultural (8)
  | 'civic_center'
  | 'school_complex'
  | 'kindergarten'
  | 'clinic_hospital'
  | 'mosque_domed'
  | 'madrasa_arch'
  | 'library_hall'
  | 'cultural_museum'
  // Business & Office (3)
  | 'office_glass_tower'
  | 'business_bank'
  | 'tech_pavilion'
  // Utility & Industrial (4)
  | 'logistics_warehouse'
  | 'workshop_hall'
  | 'power_substation'
  | 'water_tower'
  // Park & Transit (4)
  | 'park_pavilion'
  | 'amphitheater'
  | 'bus_terminal'
  | 'evacuation_shelter';

export type BuildingArchetype =
  | 'glass_tower'
  | 'domed_heritage'
  | 'courtyard_house'
  | 'balcony_apartment'
  | 'bazaar_hall'
  | 'pitched_villa'
  | 'industrial_bay'
  | 'civic_colonnade';

export type BuildingMaterialGroup =
  | 'glass_curtain'
  | 'central_asian_brick'
  | 'modern_stucco'
  | 'ceramic_heritage'
  | 'industrial_metal'
  | 'travertine_civic';

export interface BuildingSizeProfile {
  id: string;
  widthM: number;
  depthM: number;
  floors: number;
  floorHeightM: number;
  roofExtraM: number;
}

export interface BuildingTypeMeta {
  kind: BuildingKind;
  archetype: BuildingArchetype;
  materialGroup: BuildingMaterialGroup;
  sizeProfileIds: string[];
  facadeHexes: string[];
  roofHexes: string[];
  accentHexes: string[];
}

// 24 distinct catalogued building size profiles (from 6x6m kiosks up to 44x30m halls & 38m towers)
export const BUILDING_SIZE_PROFILES: BuildingSizeProfile[] = [
  { id: 'sz-kiosk-sm', widthM: 7.5, depthM: 6.5, floors: 1, floorHeightM: 3.4, roofExtraM: 0.8 },
  { id: 'sz-substation', widthM: 10.0, depthM: 8.5, floors: 1, floorHeightM: 4.2, roofExtraM: 1.0 },
  { id: 'sz-pavilion-sq', widthM: 12.0, depthM: 12.0, floors: 1, floorHeightM: 4.4, roofExtraM: 2.2 },
  { id: 'sz-water-tower', widthM: 9.0, depthM: 9.0, floors: 4, floorHeightM: 4.6, roofExtraM: 3.8 },
  { id: 'sz-cottage-sm', widthM: 13.0, depthM: 10.5, floors: 1, floorHeightM: 3.8, roofExtraM: 2.0 },
  { id: 'sz-villa-md', widthM: 15.5, depthM: 12.5, floors: 2, floorHeightM: 3.6, roofExtraM: 2.2 },
  { id: 'sz-courtyard-sm', widthM: 18.0, depthM: 16.0, floors: 1, floorHeightM: 3.9, roofExtraM: 1.2 },
  { id: 'sz-courtyard-lg', widthM: 24.0, depthM: 20.0, floors: 2, floorHeightM: 3.7, roofExtraM: 1.4 },
  { id: 'sz-shop-corner', widthM: 17.0, depthM: 13.0, floors: 2, floorHeightM: 3.9, roofExtraM: 1.1 },
  { id: 'sz-choyxona', widthM: 20.0, depthM: 14.0, floors: 1, floorHeightM: 4.4, roofExtraM: 2.6 },
  { id: 'sz-cafe-strip', widthM: 22.0, depthM: 12.0, floors: 2, floorHeightM: 3.8, roofExtraM: 1.2 },
  { id: 'sz-apt-low', widthM: 21.0, depthM: 13.5, floors: 3, floorHeightM: 3.4, roofExtraM: 1.3 },
  { id: 'sz-apt-mid-a', widthM: 26.0, depthM: 14.0, floors: 4, floorHeightM: 3.3, roofExtraM: 1.5 },
  { id: 'sz-apt-mid-b', widthM: 30.0, depthM: 15.0, floors: 5, floorHeightM: 3.3, roofExtraM: 1.6 },
  { id: 'sz-apt-tall', widthM: 22.0, depthM: 18.0, floors: 7, floorHeightM: 3.25, roofExtraM: 2.1 },
  { id: 'sz-res-tower', widthM: 20.0, depthM: 20.0, floors: 10, floorHeightM: 3.2, roofExtraM: 2.8 },
  { id: 'sz-office-mid', widthM: 24.0, depthM: 19.0, floors: 6, floorHeightM: 3.65, roofExtraM: 2.2 },
  { id: 'sz-office-tower', widthM: 23.0, depthM: 23.0, floors: 11, floorHeightM: 3.4, roofExtraM: 3.6 },
  { id: 'sz-market-hall', widthM: 34.0, depthM: 22.0, floors: 2, floorHeightM: 4.8, roofExtraM: 3.6 },
  { id: 'sz-bazaar-grand', widthM: 38.0, depthM: 26.0, floors: 2, floorHeightM: 5.0, roofExtraM: 5.2 },
  { id: 'sz-mall-wide', widthM: 36.0, depthM: 24.0, floors: 3, floorHeightM: 4.4, roofExtraM: 2.0 },
  { id: 'sz-school-wing', widthM: 32.0, depthM: 18.0, floors: 3, floorHeightM: 3.8, roofExtraM: 1.8 },
  { id: 'sz-hospital-blk', widthM: 34.0, depthM: 22.0, floors: 4, floorHeightM: 3.8, roofExtraM: 2.0 },
  { id: 'sz-warehouse-lg', widthM: 35.0, depthM: 20.0, floors: 1, floorHeightM: 7.4, roofExtraM: 2.4 },
];

const SIZE_PROFILE_MAP = new Map(BUILDING_SIZE_PROFILES.map((s) => [s.id, s]));

const MODERN_FACADES = ['#E6E1D6', '#D9DEE3', '#DCE4EA', '#CFD7DE', '#ECE8DF', '#C9D3DC'];
const BRICK_FACADES = ['#C98A63', '#BD7D58', '#D1A07A', '#B56E4D', '#C99870', '#DEC1A3'];
const TRAVERTINE_FACADES = ['#EAE2D2', '#E2D7C3', '#DFD3BD', '#EDE6D8'];
const HERITAGE_ACCENTS = ['#0E8A9E', '#117A99', '#1997A6', '#D99B26', '#2B7A8C'];
const MODERN_ACCENTS = ['#2563EB', '#0284C7', '#0F766E', '#C86D44', '#D97706'];
const ROOF_SLATES = ['#2C3540', '#39414C', '#48525E', '#334155'];
const ROOF_TERRACOTTA = ['#8C4A32', '#7C4D3B', '#9A5236', '#6D4336'];
const ROOF_DOME = ['#0E8A9E', '#1598AD', '#2B7A8C', '#C29B61'];

export const BUILDING_TYPE_CATALOG: BuildingTypeMeta[] = [
  // Residential (8)
  { kind: 'apartment_mid', archetype: 'balcony_apartment', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-apt-low', 'sz-apt-mid-a', 'sz-apt-mid-b'], facadeHexes: MODERN_FACADES, roofHexes: ROOF_SLATES, accentHexes: MODERN_ACCENTS },
  { kind: 'apartment_tall', archetype: 'balcony_apartment', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-apt-mid-b', 'sz-apt-tall'], facadeHexes: MODERN_FACADES, roofHexes: ROOF_SLATES, accentHexes: MODERN_ACCENTS },
  { kind: 'residential_tower', archetype: 'glass_tower', materialGroup: 'glass_curtain', sizeProfileIds: ['sz-apt-tall', 'sz-res-tower'], facadeHexes: ['#CBD7E3', '#BFD0DF', '#D6E0E9'], roofHexes: ROOF_SLATES, accentHexes: ['#0284C7', '#0E8A9E'] },
  { kind: 'balcony_block', archetype: 'balcony_apartment', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-apt-low', 'sz-apt-mid-a'], facadeHexes: ['#EAE3D6', '#DDD4C5', '#D6DCE0'], roofHexes: ROOF_SLATES, accentHexes: ['#C86D44', '#0F766E'] },
  { kind: 'courtyard_house', archetype: 'courtyard_house', materialGroup: 'central_asian_brick', sizeProfileIds: ['sz-courtyard-sm', 'sz-courtyard-lg'], facadeHexes: BRICK_FACADES, roofHexes: ROOF_TERRACOTTA, accentHexes: HERITAGE_ACCENTS },
  { kind: 'arched_brick_home', archetype: 'courtyard_house', materialGroup: 'central_asian_brick', sizeProfileIds: ['sz-courtyard-sm', 'sz-villa-md'], facadeHexes: BRICK_FACADES, roofHexes: ROOF_TERRACOTTA, accentHexes: HERITAGE_ACCENTS },
  { kind: 'terraced_villa', archetype: 'pitched_villa', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-cottage-sm', 'sz-villa-md'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ROOF_TERRACOTTA, accentHexes: ['#3D7A5A', '#C86D44'] },
  { kind: 'town_dormitory', archetype: 'balcony_apartment', materialGroup: 'central_asian_brick', sizeProfileIds: ['sz-apt-low', 'sz-apt-mid-a'], facadeHexes: ['#D5A888', '#DFC7B0', '#C98A63'], roofHexes: ROOF_SLATES, accentHexes: ['#2B7A8C', '#D99B26'] },
  // Commercial & Hospitality (7)
  { kind: 'market_hall', archetype: 'bazaar_hall', materialGroup: 'central_asian_brick', sizeProfileIds: ['sz-market-hall', 'sz-mall-wide'], facadeHexes: BRICK_FACADES, roofHexes: ROOF_TERRACOTTA, accentHexes: HERITAGE_ACCENTS },
  { kind: 'chorsu_bazaar', archetype: 'domed_heritage', materialGroup: 'ceramic_heritage', sizeProfileIds: ['sz-bazaar-grand', 'sz-market-hall'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ROOF_DOME, accentHexes: HERITAGE_ACCENTS },
  { kind: 'shop_corner', archetype: 'courtyard_house', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-shop-corner', 'sz-cafe-strip'], facadeHexes: MODERN_FACADES, roofHexes: ROOF_SLATES, accentHexes: MODERN_ACCENTS },
  { kind: 'shopping_mall', archetype: 'bazaar_hall', materialGroup: 'glass_curtain', sizeProfileIds: ['sz-mall-wide', 'sz-market-hall'], facadeHexes: ['#D4DFE8', '#E2E8EE'], roofHexes: ROOF_SLATES, accentHexes: ['#0284C7', '#D97706'] },
  { kind: 'choyxona', archetype: 'pitched_villa', materialGroup: 'ceramic_heritage', sizeProfileIds: ['sz-choyxona', 'sz-pavilion-sq'], facadeHexes: ['#EFE5D2', '#E5D5BC'], roofHexes: ['#0E8A9E', '#8C4A32'], accentHexes: ['#0E8A9E', '#D99B26'] },
  { kind: 'restaurant_cafe', archetype: 'pitched_villa', materialGroup: 'central_asian_brick', sizeProfileIds: ['sz-shop-corner', 'sz-cafe-strip'], facadeHexes: BRICK_FACADES, roofHexes: ROOF_TERRACOTTA, accentHexes: ['#D97706', '#0F766E'] },
  { kind: 'boutique_hotel', archetype: 'balcony_apartment', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-office-mid', 'sz-apt-tall'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ROOF_SLATES, accentHexes: ['#D99B26', '#0E8A9E'] },
  // Civic & Cultural (8)
  { kind: 'civic_center', archetype: 'civic_colonnade', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-school-wing', 'sz-hospital-blk'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ROOF_SLATES, accentHexes: ['#0E8A9E', '#D99B26'] },
  { kind: 'school_complex', archetype: 'civic_colonnade', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-school-wing', 'sz-apt-mid-b'], facadeHexes: ['#ECE4D2', '#DFE5E8'], roofHexes: ROOF_TERRACOTTA, accentHexes: ['#0F766E', '#2563EB'] },
  { kind: 'kindergarten', archetype: 'pitched_villa', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-courtyard-sm', 'sz-choyxona'], facadeHexes: ['#F5EBD6', '#EBF1E4'], roofHexes: ['#C86D44', '#2B7A8C'], accentHexes: ['#E05A3F', '#E3A72F'] },
  { kind: 'clinic_hospital', archetype: 'civic_colonnade', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-hospital-blk', 'sz-office-mid'], facadeHexes: ['#EEF2F5', '#E4EBEF'], roofHexes: ROOF_SLATES, accentHexes: ['#DC2626', '#0284C7'] },
  { kind: 'mosque_domed', archetype: 'domed_heritage', materialGroup: 'ceramic_heritage', sizeProfileIds: ['sz-courtyard-lg', 'sz-market-hall'], facadeHexes: ['#EFE6D5', '#E7DAC2'], roofHexes: ROOF_DOME, accentHexes: ['#0E8A9E', '#D99B26'] },
  { kind: 'madrasa_arch', archetype: 'domed_heritage', materialGroup: 'ceramic_heritage', sizeProfileIds: ['sz-courtyard-lg', 'sz-bazaar-grand'], facadeHexes: ['#E4D2B7', '#D6B896'], roofHexes: ['#0E8A9E', '#1598AD'], accentHexes: ['#117A99', '#D99B26'] },
  { kind: 'library_hall', archetype: 'civic_colonnade', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-courtyard-lg', 'sz-office-mid'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ROOF_SLATES, accentHexes: ['#0E8A9E', '#7C4D3B'] },
  { kind: 'cultural_museum', archetype: 'domed_heritage', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-market-hall', 'sz-school-wing'], facadeHexes: ['#EFE7D8', '#E5DCCB'], roofHexes: ['#0E8A9E', '#C29B61'], accentHexes: ['#D99B26', '#0E8A9E'] },
  // Business & Office (3)
  { kind: 'office_glass_tower', archetype: 'glass_tower', materialGroup: 'glass_curtain', sizeProfileIds: ['sz-office-tower', 'sz-res-tower'], facadeHexes: ['#B8CCDC', '#C4D7E5', '#A9C2D6'], roofHexes: ['#1E293B', '#334155'], accentHexes: ['#0284C7', '#0EA5E9'] },
  { kind: 'business_bank', archetype: 'glass_tower', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-office-mid', 'sz-apt-tall'], facadeHexes: ['#DCE1E4', '#E6E1D4'], roofHexes: ROOF_SLATES, accentHexes: ['#D99B26', '#0F766E'] },
  { kind: 'tech_pavilion', archetype: 'bazaar_hall', materialGroup: 'glass_curtain', sizeProfileIds: ['sz-cafe-strip', 'sz-courtyard-sm'], facadeHexes: ['#D5E3EE', '#E4ECF2'], roofHexes: ['#334155', '#475569'], accentHexes: ['#06B6D4', '#2563EB'] },
  // Utility & Industrial (4)
  { kind: 'logistics_warehouse', archetype: 'industrial_bay', materialGroup: 'industrial_metal', sizeProfileIds: ['sz-warehouse-lg', 'sz-mall-wide'], facadeHexes: ['#9AA6B2', '#8B99A6', '#A7B1BA'], roofHexes: ['#475569', '#52606D'], accentHexes: ['#D97706', '#0284C7'] },
  { kind: 'workshop_hall', archetype: 'industrial_bay', materialGroup: 'industrial_metal', sizeProfileIds: ['sz-cafe-strip', 'sz-courtyard-lg'], facadeHexes: ['#A4AEBA', '#96A2AE'], roofHexes: ['#4B5563', '#3F4A56'], accentHexes: ['#C86D44', '#64748B'] },
  { kind: 'power_substation', archetype: 'industrial_bay', materialGroup: 'industrial_metal', sizeProfileIds: ['sz-substation', 'sz-kiosk-sm'], facadeHexes: ['#94A3B8', '#8391A1'], roofHexes: ['#334155'], accentHexes: ['#F59E0B'] },
  { kind: 'water_tower', archetype: 'glass_tower', materialGroup: 'industrial_metal', sizeProfileIds: ['sz-water-tower'], facadeHexes: ['#B4C2CF', '#CBD5E1'], roofHexes: ['#0284C7'], accentHexes: ['#0284C7'] },
  // Park & Transit (4)
  { kind: 'park_pavilion', archetype: 'pitched_villa', materialGroup: 'ceramic_heritage', sizeProfileIds: ['sz-pavilion-sq', 'sz-kiosk-sm'], facadeHexes: ['#EFE8DA', '#E7DEC9'], roofHexes: ['#0E8A9E', '#3D7A5A'], accentHexes: ['#3D7A5A', '#D99B26'] },
  { kind: 'amphitheater', archetype: 'civic_colonnade', materialGroup: 'travertine_civic', sizeProfileIds: ['sz-courtyard-lg', 'sz-pavilion-sq'], facadeHexes: TRAVERTINE_FACADES, roofHexes: ['#64748B'], accentHexes: ['#0E8A9E'] },
  { kind: 'bus_terminal', archetype: 'bazaar_hall', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-cafe-strip', 'sz-shop-corner'], facadeHexes: ['#DEE4E8', '#E9E4DA'], roofHexes: ['#334155'], accentHexes: ['#F59E0B', '#0284C7'] },
  { kind: 'evacuation_shelter', archetype: 'civic_colonnade', materialGroup: 'modern_stucco', sizeProfileIds: ['sz-school-wing', 'sz-courtyard-lg'], facadeHexes: ['#F1F5F9', '#E2E8F0'], roofHexes: ['#0F766E', '#0284C7'], accentHexes: ['#10B981', '#F59E0B'] },
];

export type CoastalFacilityKind =
  | 'boardwalk_deck'
  | 'coastal_promenade'
  | 'resort_hotel'
  | 'beach_cafe'
  | 'beach_shop'
  | 'lifeguard_tower'
  | 'umbrella_set'
  | 'beach_volleyball'
  | 'cabana_row'
  | 'tourist_pier'
  | 'marina_pier'
  | 'island_deck';

export interface RoadNode {
  x: number;
  y: number;
  z: number;
}

export type RoadKind = 'town_avenue' | 'town_street' | 'valley_bridge' | 'coastal_boulevard' | 'island_path';

export interface RoadPolylineSpec {
  id: string;
  kind: RoadKind;
  widthM: number;
  lanes: number;
  points: RoadNode[];
  isBridge?: boolean;
  bridgeDeckY?: number;
  hasSidewalks?: boolean;
  totalLengthM: number;
  cumulativeLengths: number[];
}

export interface IntersectionNodeSpec {
  id: string;
  district: 'north_town' | 'south_town' | 'coast';
  x: number;
  y: number;
  z: number;
  hasTrafficSignal: boolean;
  isRoundabout?: boolean;
  roundaboutRadiusM?: number;
  cycleOffsetS: number;
  cycleDurationS: number;
  roadWidthXM: number;
  roadWidthZM: number;
}

export interface CrosswalkSpec {
  id: string;
  intersectionId: string;
  /** 'ns' crosswalk crosses the E-W street (pedestrian walks N-S, active during NS green) */
  phaseAxis: 'ns' | 'ew';
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  widthM: number;
}

export interface BusStopSpec {
  id: string;
  district: 'north_town' | 'south_town' | 'coast';
  x: number;
  y: number;
  z: number;
  yawRad: number;
  sidewalkNodeId: string;
}

export interface EvacuationShelterSpec {
  id: string;
  zone: 'north_town' | 'south_town' | 'island_main' | 'island_north';
  label: string;
  x: number;
  y: number;
  z: number;
  radiusM: number;
  sidewalkNodeId?: string;
}

export type RoadSignKind =
  | 'stop'
  | 'ped_crossing'
  | 'speed_40'
  | 'speed_60'
  | 'bridge_ahead';

export interface RoadSignSpec {
  id: string;
  district: 'north_town' | 'south_town' | 'bridge';
  kind: RoadSignKind;
  x: number;
  y: number;
  z: number;
  yawRad: number;
}

export interface CourtyardPathSpec {
  id: string;
  district: 'north_town' | 'south_town';
  x: number;
  y: number;
  z: number;
  widthM: number;
  lengthM: number;
  yawRad: number;
}

export type UrbanTreeSpecies = 'plane_tree' | 'poplar' | 'cypress' | 'ornamental';

export interface UrbanTreeSpec {
  id: string;
  district: 'north_town' | 'south_town';
  species: UrbanTreeSpecies;
  x: number;
  y: number;
  z: number;
  heightM: number;
  crownRadiusM: number;
  yawRad: number;
  tintHex: string;
}

export interface StreetFurnitureSpec {
  id: string;
  kind: 'bench' | 'bollard' | 'planter' | 'hydrant' | 'trash_bin';
  x: number;
  y: number;
  z: number;
  yawRad: number;
}

export interface PedestrianGraphNode {
  id: string;
  zone: 'north_town' | 'south_town' | 'north_beach' | 'south_beach' | 'island_main' | 'island_north';
  x: number;
  y: number;
  z: number;
  kind: 'sidewalk' | 'crosswalk_end' | 'plaza' | 'bus_stop' | 'shelter' | 'boardwalk';
  intersectionId?: string;
}

export interface PedestrianGraphSegment {
  id: string;
  aId: string;
  bId: string;
  lengthM: number;
  kind: 'sidewalk' | 'crosswalk' | 'plaza_walk' | 'boardwalk';
  crosswalkId?: string;
  intersectionId?: string;
  phaseAxis?: 'ns' | 'ew';
}

export interface LoopIntersectionStop {
  intersectionId: string;
  distanceM: number;
  /** Axis the vehicle is traveling along when entering this intersection */
  travelAxis: 'ns' | 'ew';
  crosswalkId?: string;
}

export interface TrafficLoopSpec {
  id: string;
  label: string;
  kind:
    | 'valley_grand_loop'
    | 'north_town_loop'
    | 'north_east_loop'
    | 'south_town_loop'
    | 'south_east_loop'
    | 'north_coast_shuttle'
    | 'south_coast_shuttle';
  waypoints: RoadNode[];
  cumulativeLengths: number[];
  totalLengthM: number;
  isCoastalEvacRoute: boolean;
  intersectionStops: LoopIntersectionStop[];
}

export interface BuildingLotSpec {
  id: string;
  district: 'north_town' | 'south_town';
  kind: BuildingKind;
  archetype: BuildingArchetype;
  materialGroup: BuildingMaterialGroup;
  sizeProfileId: string;
  x: number;
  y: number;
  z: number;
  widthM: number;
  depthM: number;
  heightM: number;
  floors: number;
  yawRad: number;
  facadeHex: string;
  roofHex: string;
  accentHex: string;
}

export interface ParkPlazaSpec {
  id: string;
  district: 'north_town' | 'south_town';
  x: number;
  y: number;
  z: number;
  radiusM: number;
}

export interface CoastalFacilitySpec {
  id: string;
  zone: 'north_beach' | 'south_beach' | 'island_main' | 'island_north';
  kind: CoastalFacilityKind;
  x: number;
  y: number;
  z: number;
  widthM: number;
  depthM: number;
  heightM: number;
  yawRad: number;
  colorHex: string;
}

export interface StreetLampSpec {
  x: number;
  y: number;
  z: number;
  /** World-space road centerline point that this lamp illuminates */
  roadX: number;
  roadZ: number;
  /** Three.js Y-rotation angle such that local +X (cos(yaw), 0, -sin(yaw)) points inward toward the road */
  yawRad: number;
  kind: 'town' | 'coast';
}

export interface WetlandWalkwayPoint {
  x: number;
  y: number;
  z: number;
}

export interface WetlandOverlookSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  yawRad: number;
  radiusM: number;
}

export interface WetlandWalkwaySpec {
  id: string;
  district: 'north_wetland';
  widthM: number;
  points: WetlandWalkwayPoint[];
  overlooks: WetlandOverlookSpec[];
}

export interface CommTowerSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  heightM: number;
  padRadiusM: number;
}

export interface LighthouseSpec {
  id: string;
  islandId: string;
  x: number;
  y: number;
  z: number;
  heightM: number;
  baseRadiusM: number;
}

export interface ValleyBridgeSpec {
  bridgeX: number;
  northEndZ: number;
  southEndZ: number;
  midZ: number;
  bridgeStartZ: number;
  bridgeEndZ: number;
  trussStartZ: number;
  trussEndZ: number;
  northAbutY: number;
  southAbutY: number;
  deckY: number;
  widthM: number;
  sidewalkWidthM: number;
  deckSlabThickM: number;
  trussDepthM: number;
  asphaltThickM: number;
}

export interface WorldInfrastructurePlan {
  scenarioId: ScenarioId;
  roads: RoadPolylineSpec[];
  trafficLoops: TrafficLoopSpec[];
  intersections: IntersectionNodeSpec[];
  crosswalks: CrosswalkSpec[];
  busStops: BusStopSpec[];
  evacuationShelters: EvacuationShelterSpec[];
  streetFurniture: StreetFurnitureSpec[];
  roadSigns: RoadSignSpec[];
  courtyardPaths: CourtyardPathSpec[];
  urbanTrees: UrbanTreeSpec[];
  pedestrianNodes: PedestrianGraphNode[];
  pedestrianSegments: PedestrianGraphSegment[];
  buildings: BuildingLotSpec[];
  blockTerraces: TownBlockTerrace[];
  parks: ParkPlazaSpec[];
  coastalFacilities: CoastalFacilitySpec[];
  streetLamps: StreetLampSpec[];
  wetlandWalkway: WetlandWalkwaySpec;
  commTower: CommTowerSpec;
  lighthouse: LighthouseSpec;
  bridgeSpec: ValleyBridgeSpec;
  northFlatY: number;
  southFlatY: number;
  townBounds: {
    north: { minX: number; maxX: number; minZ: number; maxZ: number };
    south: { minX: number; maxX: number; minZ: number; maxZ: number };
  };
  coastAnchors: {
    northBeach: Vec2;
    southBeach: Vec2;
    foothillNorthCenter: Vec2;
    foothillSouthCenter: Vec2;
    bridgeCenter: Vec2;
  };
}

/**
 * Single deterministic C1-smooth bridge profile shared identically by:
 * - bridge asphalt carriageway & reinforced concrete deck slab
 * - steel Warren truss karkas, cross-girders, and concrete pier caps
 * - North & South town approach ramps & vehicle traffic loops
 * - bridge pedestrian sidewalks & street lamps
 */
export function sampleValleyBridgeDeckY(
  z: number,
  fallbackGroundY: number,
  spec: ValleyBridgeSpec
): number {
  if (z <= spec.bridgeStartZ || z >= spec.bridgeEndZ) {
    return fallbackGroundY;
  }

  let profileY: number;
  if (z < spec.trussStartZ) {
    const t = Math.max(0, Math.min(1, (z - spec.bridgeStartZ) / Math.max(1, spec.trussStartZ - spec.bridgeStartZ)));
    const s = t * t * (3 - 2 * t);
    profileY = spec.northAbutY + (spec.deckY - spec.northAbutY) * s;
  } else if (z > spec.trussEndZ) {
    const t = Math.max(0, Math.min(1, (spec.bridgeEndZ - z) / Math.max(1, spec.bridgeEndZ - spec.trussEndZ)));
    const s = t * t * (3 - 2 * t);
    profileY = spec.southAbutY + (spec.deckY - spec.southAbutY) * s;
  } else {
    const trussHalf = Math.max(1, (spec.trussEndZ - spec.trussStartZ) * 0.5);
    const u = Math.max(-1, Math.min(1, (z - spec.midZ) / trussHalf));
    const camber = 1.15 * 0.5 * (1 + Math.cos(u * Math.PI));
    profileY = spec.deckY + camber;
  }

  return Math.max(fallbackGroundY, profileY);
}

export type SignalAspect = 'green' | 'yellow' | 'red' | 'flash_yellow';

export function evaluateIntersectionSignal(
  intersection: IntersectionNodeSpec,
  timeS: number,
  evacuationActive: boolean
): { nsAspect: SignalAspect; ewAspect: SignalAspect; pedNsGo: boolean; pedEwGo: boolean } {
  if (!intersection.hasTrafficSignal) {
    return { nsAspect: 'green', ewAspect: 'green', pedNsGo: true, pedEwGo: true };
  }
  if (evacuationActive) {
    // Emergency caution cycle: flashing yellow keeps evacuation traffic flowing while crosswalks yield to pedestrians
    return { nsAspect: 'flash_yellow', ewAspect: 'flash_yellow', pedNsGo: true, pedEwGo: true };
  }
  const dur = Math.max(12, intersection.cycleDurationS);
  const t = ((timeS + intersection.cycleOffsetS) % dur + dur) % dur;
  const nsGreenEnd = dur * 0.42;
  const nsYellowEnd = dur * 0.50;
  const ewGreenEnd = dur * 0.92;

  if (t < nsGreenEnd) {
    return { nsAspect: 'green', ewAspect: 'red', pedNsGo: true, pedEwGo: false };
  }
  if (t < nsYellowEnd) {
    return { nsAspect: 'yellow', ewAspect: 'red', pedNsGo: false, pedEwGo: false };
  }
  if (t < ewGreenEnd) {
    return { nsAspect: 'red', ewAspect: 'green', pedNsGo: false, pedEwGo: true };
  }
  return { nsAspect: 'red', ewAspect: 'yellow', pedNsGo: false, pedEwGo: false };
}

const INFRA_CACHE = new Map<ScenarioId, WorldInfrastructurePlan>();
const UMBRELLA_PALETTE = ['#E05A3F', '#24829E', '#E3A72F', '#328E6E', '#D85A7F'];

function computeCumulativeLengths(pts: RoadNode[]): { cumulative: number[]; total: number } {
  const cumulative = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const dz = pts[i].z - pts[i - 1].z;
    total += Math.hypot(dx, dy, dz);
    cumulative.push(total);
  }
  return { cumulative, total };
}

export function sampleLoopPoint(
  loop: TrafficLoopSpec,
  distanceM: number
): { x: number; y: number; z: number; headingRad: number; slopePitchRad: number } {
  const total = Math.max(1, loop.totalLengthM);
  let d = distanceM % total;
  if (d < 0) d += total;

  const pts = loop.waypoints;
  const cum = loop.cumulativeLengths;
  let seg = 0;
  while (seg < cum.length - 2 && cum[seg + 1] < d) {
    seg++;
  }
  const segStart = cum[seg];
  const segEnd = cum[seg + 1];
  const segLen = Math.max(0.01, segEnd - segStart);
  const t = Math.max(0, Math.min(1, (d - segStart) / segLen));

  const a = pts[seg];
  const b = pts[seg + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const horizLen = Math.max(0.01, Math.hypot(dx, dz));

  return {
    x: a.x + dx * t,
    y: a.y + dy * t,
    z: a.z + dz * t,
    headingRad: Math.atan2(dz, dx),
    slopePitchRad: Math.atan2(dy, horizLen),
  };
}

function sampleDryGround(x: number, z: number, scenario: ScenarioDefinition): number {
  const meshY = sampleMacroTerrainMeshY(x, z, scenario).y;
  return Math.max(0.4, meshY);
}

/**
 * Returns a guaranteed flat grade elevation >= max soil mesh Y across the entire rotated
 * footprint plus SOIL_BELOW_ASPHALT_M (+ optional extra lift).
 */
function sampleFootprintGradeY(
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  yawRad: number,
  scenario: ScenarioDefinition,
  extraLiftM = 0
): number {
  let maxY = sampleMacroTerrainMeshY(x, z, scenario).y;
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const steps = [-1, 0, 1];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (steps[i] === 0 && steps[j] === 0) continue;
      const lx = steps[i] * halfW;
      const lz = steps[j] * halfD;
      const wx = x + lx * cos + lz * sin;
      const wz = z - lx * sin + lz * cos;
      const ty = sampleMacroTerrainMeshY(wx, wz, scenario).y;
      if (ty > maxY) maxY = ty;
    }
  }
  return Math.max(0.4, maxY) + SOIL_BELOW_ASPHALT_M + extraLiftM;
}

/**
 * Samples the maximum soil mesh Y across a circular pad rim and center.
 */
function sampleCircleGradeY(
  x: number,
  z: number,
  radiusM: number,
  scenario: ScenarioDefinition,
  extraLiftM = 0
): number {
  let maxY = sampleMacroTerrainMeshY(x, z, scenario).y;
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2;
    const tyOuter = sampleMacroTerrainMeshY(x + Math.cos(ang) * radiusM, z + Math.sin(ang) * radiusM, scenario).y;
    if (tyOuter > maxY) maxY = tyOuter;
    if (a % 2 === 0) {
      const tyInner = sampleMacroTerrainMeshY(
        x + Math.cos(ang) * (radiusM * 0.5),
        z + Math.sin(ang) * (radiusM * 0.5),
        scenario
      ).y;
      if (tyInner > maxY) maxY = tyInner;
    }
  }
  return Math.max(0.4, maxY) + SOIL_BELOW_ASPHALT_M + extraLiftM;
}

/**
 * Samples maximum soil mesh Y across a road cross-section (including optional sidewalk shoulders)
 * so asphalt always sits strictly >= SOIL_BELOW_ASPHALT_M above terrain on both edges.
 */
function sampleRoadCrossSectionGradeY(
  x: number,
  z: number,
  nx: number,
  nz: number,
  halfSpanM: number,
  scenario: ScenarioDefinition
): number {
  let maxY = sampleMacroTerrainMeshY(x, z, scenario).y;
  const offsets = [-1, -0.5, 0.5, 1];
  for (let i = 0; i < offsets.length; i++) {
    const s = offsets[i] * halfSpanM;
    const ty = sampleMacroTerrainMeshY(x + nx * s, z + nz * s, scenario).y;
    if (ty > maxY) maxY = ty;
  }
  return Math.max(0.4, maxY) + SOIL_BELOW_ASPHALT_M;
}

function findMainlandBeachX(
  z: number,
  scenario: ScenarioDefinition,
  targetElevationM = 2.4
): number | null {
  const coastGuess = macroCoastlineX(z, scenario.id);
  let bestX: number | null = null;
  let bestScore = Infinity;

  for (let offset = -125; offset <= 30; offset += 6) {
    const px = coastGuess + offset;
    const w = sampleHydrologyWaterAt(px, z, scenario);
    if (w.kind !== null) continue;
    const m = sampleMacroTerrainMeshY(px, z, scenario);
    if (m.y < 1.1 || m.y > 9.5 || m.slope > 0.36) continue;
    const score = Math.abs(m.y - targetElevationM) + m.slope * 4;
    if (score < bestScore) {
      bestScore = score;
      bestX = px;
    }
  }
  return bestX;
}

function sampleCatmullRomVec2(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1.x +
      (-p0.x + p2.x) * t +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
  const z =
    0.5 *
    (2 * p1.z +
      (-p0.z + p2.z) * t +
      (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
      (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
  return { x, z };
}

function subdivideRoad(
  id: string,
  kind: RoadPolylineSpec['kind'],
  widthM: number,
  lanes: number,
  anchors: Vec2[],
  scenario: ScenarioDefinition,
  stepM = 8,
  bridgeSpec?: ValleyBridgeSpec,
  hasSidewalks = true,
  smoothSpline = false
): RoadPolylineSpec {
  const sampled2D: Vec2[] = [];
  if (smoothSpline && anchors.length >= 3) {
    for (let i = 0; i < anchors.length - 1; i++) {
      const p1 = anchors[i];
      const p2 = anchors[i + 1];
      const p0 = i > 0 ? anchors[i - 1] : { x: p1.x * 2 - p2.x, z: p1.z * 2 - p2.z };
      const p3 =
        i < anchors.length - 2
          ? anchors[i + 2]
          : { x: p2.x * 2 - p1.x, z: p2.z * 2 - p1.z };
      const segDist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const steps = Math.max(4, Math.ceil(segDist / stepM));
      for (let s = 0; s <= steps; s++) {
        if (i > 0 && s === 0) continue;
        sampled2D.push(sampleCatmullRomVec2(p0, p1, p2, p3, s / steps));
      }
    }
  } else {
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(dist / stepM));
      for (let s = 0; s <= steps; s++) {
        if (i > 0 && s === 0) continue;
        const t = s / steps;
        sampled2D.push({
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
        });
      }
    }
  }

  const rawPts: Array<{ x: number; z: number; nx: number; nz: number }> = sampled2D.map(
    (pt, i) => {
      const prev = sampled2D[Math.max(0, i - 1)];
      const next = sampled2D[Math.min(sampled2D.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      return {
        x: pt.x,
        z: pt.z,
        nx: -dz / len,
        nz: dx / len,
      };
    }
  );

  const crossHalf = widthM * 0.5 + (hasSidewalks ? 3.6 : 1.0);
  const rawYs = rawPts.map((pt, i) => {
    const prev = rawPts[Math.max(0, i - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
    const mdx = next.x - prev.x;
    const mdz = next.z - prev.z;
    const mlen = Math.max(0.01, Math.hypot(mdx, mdz));
    const mnx = -mdz / mlen;
    const mnz = mdx / mlen;
    let y = Math.max(
      sampleRoadCrossSectionGradeY(pt.x, pt.z, pt.nx, pt.nz, crossHalf, scenario),
      sampleRoadCrossSectionGradeY(pt.x, pt.z, mnx, mnz, crossHalf, scenario)
    );
    if (bridgeSpec) {
      y = sampleValleyBridgeDeckY(pt.z, y, bridgeSpec);
    }
    return y;
  });

  // Keep bridge curve exact so piers, steel truss karkas, concrete slab, asphalt, and vehicles share one curve
  const nodes: RoadNode[] = rawPts.map((pt, i) => {
    if (bridgeSpec) {
      return { x: pt.x, y: rawYs[i], z: pt.z };
    }
    const yPrev = i > 0 ? rawYs[i - 1] : rawYs[i];
    const yNext = i < rawYs.length - 1 ? rawYs[i + 1] : rawYs[i];
    const smoothed = Math.max(rawYs[i], (yPrev + rawYs[i] * 2 + yNext) * 0.25);
    return { x: pt.x, y: smoothed, z: pt.z };
  });

  const { cumulative, total } = computeCumulativeLengths(nodes);
  return {
    id,
    kind,
    widthM,
    lanes,
    points: nodes,
    isBridge: Boolean(bridgeSpec),
    bridgeDeckY: bridgeSpec?.deckY,
    hasSidewalks,
    totalLengthM: total,
    cumulativeLengths: cumulative,
  };
}

function buildTrafficLoop(
  id: string,
  label: string,
  kind: TrafficLoopSpec['kind'],
  rawAnchors: Vec2[],
  scenario: ScenarioDefinition,
  isCoastalEvacRoute: boolean,
  bridgeSpec: ValleyBridgeSpec,
  intersections: IntersectionNodeSpec[],
  crosswalks: CrosswalkSpec[]
): TrafficLoopSpec {
  const closed = [...rawAnchors, rawAnchors[0]];
  const nodes: RoadNode[] = [];
  for (let i = 0; i < closed.length - 1; i++) {
    const a = closed[i];
    const b = closed[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const isBridgeSpan =
      Math.abs(a.x - bridgeSpec.bridgeX) < 12 && Math.abs(b.x - bridgeSpec.bridgeX) < 12;
    const steps = Math.max(1, Math.ceil(dist / (isBridgeSpan ? 8 : 10)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = a.x + dx * t;
      const z = a.z + dz * t;
      let y = sampleRoadCrossSectionGradeY(x, z, nx, nz, 6.4, scenario);
      if (Math.abs(x - bridgeSpec.bridgeX) < 12) {
        y = sampleValleyBridgeDeckY(z, y, bridgeSpec);
      }
      nodes.push({ x, y, z });
    }
  }
  nodes.push({ ...nodes[0] });
  const { cumulative, total } = computeCumulativeLengths(nodes);

  // Detect intersections along this loop so vehicles stop cleanly at red lights & crosswalks
  const intersectionStops: LoopIntersectionStop[] = [];
  const lastSeenDist = new Map<string, number>();
  for (let i = 1; i < nodes.length - 1; i++) {
    const p = nodes[i];
    const prev = nodes[i - 1];
    const next = nodes[i + 1];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const travelAxis: 'ns' | 'ew' = Math.abs(dz) >= Math.abs(dx) ? 'ns' : 'ew';
    for (const inter of intersections) {
      if (!inter.hasTrafficSignal) continue;
      if (Math.hypot(p.x - inter.x, p.z - inter.z) <= 10.5) {
        const d = cumulative[i];
        const prevD = lastSeenDist.get(inter.id);
        if (prevD === undefined || d - prevD > 65) {
          lastSeenDist.set(inter.id, d);
          const stopDist = ((d - 9.5) % total + total) % total;
          const cw = crosswalks.find(
            (c) => c.intersectionId === inter.id && c.phaseAxis !== travelAxis
          );
          intersectionStops.push({
            intersectionId: inter.id,
            distanceM: stopDist,
            travelAxis,
            crosswalkId: cw?.id,
          });
        }
      }
    }
  }

  return {
    id,
    label,
    kind,
    waypoints: nodes,
    cumulativeLengths: cumulative,
    totalLengthM: total,
    isCoastalEvacRoute,
    intersectionStops,
  };
}

function pointToPolylineDistXZ(x: number, z: number, pts: readonly RoadNode[]): number {
  let minD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) {
      const d = Math.hypot(x - a.x, z - a.z);
      if (d < minD) minD = d;
      continue;
    }
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < minD) minD = d;
  }
  return minD;
}

function isFootprintClearOfRoads(
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  yawRad: number,
  roads: readonly RoadPolylineSpec[],
  extraSetbackM: number
): boolean {
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  const samplePts: Array<[number, number]> = [
    [0, 0],
    [-halfW, -halfD],
    [halfW, -halfD],
    [-halfW, halfD],
    [halfW, halfD],
    [0, -halfD],
    [0, halfD],
    [-halfW, 0],
    [halfW, 0],
  ];
  for (const road of roads) {
    const minDist = road.widthM * 0.5 + extraSetbackM;
    for (const [lx, lz] of samplePts) {
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      if (pointToPolylineDistXZ(wx, wz, road.points) < minDist) {
        return false;
      }
    }
  }
  return true;
}

interface LoopRoadSlice {
  roadId: string;
  fromXZ?: Vec2;
  toXZ?: Vec2;
  reverse?: boolean;
}

function findNearestNodeIndexXZ(pts: readonly RoadNode[], target: Vec2): number {
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - target.x, pts[i].z - target.z);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function buildTrafficLoopFromRoadSegments(
  id: string,
  label: string,
  kind: TrafficLoopSpec['kind'],
  roadMap: Map<string, RoadPolylineSpec>,
  slices: LoopRoadSlice[],
  isCoastalEvacRoute: boolean,
  intersections: IntersectionNodeSpec[],
  crosswalks: CrosswalkSpec[]
): TrafficLoopSpec {
  const nodes: RoadNode[] = [];
  for (const sl of slices) {
    const road = roadMap.get(sl.roadId);
    if (!road || road.points.length < 2) continue;

    let i0 = 0;
    let i1 = road.points.length - 1;
    if (sl.fromXZ) i0 = findNearestNodeIndexXZ(road.points, sl.fromXZ);
    if (sl.toXZ) i1 = findNearestNodeIndexXZ(road.points, sl.toXZ);
    if (sl.reverse && !sl.fromXZ && !sl.toXZ) {
      i0 = road.points.length - 1;
      i1 = 0;
    }

    const step = i1 >= i0 ? 1 : -1;
    const isSliceEnd = (idx: number) => (step > 0 ? idx <= i1 : idx >= i1);
    for (let idx = i0; isSliceEnd(idx); idx += step) {
      const pt = road.points[idx];
      const prev = nodes[nodes.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 0.25) {
        nodes.push({ x: pt.x, y: pt.y, z: pt.z });
      }
    }
  }

  if (nodes.length < 2) {
    throw new Error(`Traffic loop ${id} produced fewer than 2 waypoints`);
  }
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (Math.hypot(first.x - last.x, first.z - last.z) > 0.25) {
    nodes.push({ x: first.x, y: first.y, z: first.z });
  } else {
    nodes[nodes.length - 1] = { x: first.x, y: first.y, z: first.z };
  }

  const { cumulative, total } = computeCumulativeLengths(nodes);

  const intersectionStops: LoopIntersectionStop[] = [];
  const lastSeenDist = new Map<string, number>();
  for (let i = 1; i < nodes.length - 1; i++) {
    const p = nodes[i];
    const prev = nodes[i - 1];
    const next = nodes[i + 1];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const travelAxis: 'ns' | 'ew' = Math.abs(dz) >= Math.abs(dx) ? 'ns' : 'ew';
    for (const inter of intersections) {
      if (!inter.hasTrafficSignal) continue;
      if (Math.hypot(p.x - inter.x, p.z - inter.z) <= 10.5) {
        const d = cumulative[i];
        const prevD = lastSeenDist.get(inter.id);
        if (prevD === undefined || d - prevD > 65) {
          lastSeenDist.set(inter.id, d);
          const stopDist = ((d - 9.5) % total + total) % total;
          const cw = crosswalks.find(
            (c) => c.intersectionId === inter.id && c.phaseAxis !== travelAxis
          );
          intersectionStops.push({
            intersectionId: inter.id,
            distanceM: stopDist,
            travelAxis,
            crosswalkId: cw?.id,
          });
        }
      }
    }
  }

  return {
    id,
    label,
    kind,
    waypoints: nodes,
    cumulativeLengths: cumulative,
    totalLengthM: total,
    isCoastalEvacRoute,
    intersectionStops,
  };
}

function makeBuildingLot(
  id: string,
  district: 'north_town' | 'south_town',
  typeMeta: BuildingTypeMeta,
  x: number,
  z: number,
  yawRad: number,
  seed: number,
  scenario: ScenarioDefinition,
  maxWidthM: number,
  maxDepthM: number
): BuildingLotSpec {
  const sizeId = typeMeta.sizeProfileIds[seed % typeMeta.sizeProfileIds.length];
  const profile = SIZE_PROFILE_MAP.get(sizeId) ?? BUILDING_SIZE_PROFILES[0];
  const widthM = Math.min(profile.widthM, maxWidthM);
  const depthM = Math.min(profile.depthM, maxDepthM);
  const heightM = profile.floors * profile.floorHeightM + profile.roofExtraM;
  const y = sampleFootprintGradeY(x, z, widthM * 0.5 + 0.8, depthM * 0.5 + 0.8, yawRad, scenario, 0.04);

  return {
    id,
    district,
    kind: typeMeta.kind,
    archetype: typeMeta.archetype,
    materialGroup: typeMeta.materialGroup,
    sizeProfileId: profile.id,
    x,
    y,
    z,
    widthM,
    depthM,
    heightM,
    floors: profile.floors,
    yawRad,
    facadeHex: typeMeta.facadeHexes[seed % typeMeta.facadeHexes.length],
    roofHex: typeMeta.roofHexes[(seed * 3) % typeMeta.roofHexes.length],
    accentHex: typeMeta.accentHexes[(seed * 5) % typeMeta.accentHexes.length],
  };
}

let _lotSeq = 0;

function pickDistrictBuildingMeta(
  cx: number,
  rz: number,
  lIdx: number,
  seed: number
): BuildingTypeMeta {
  // Deterministic urban zoning across Hybrid Modern + Central Asian districts
  const find = (k: BuildingKind) =>
    BUILDING_TYPE_CATALOG.find((m) => m.kind === k) ?? BUILDING_TYPE_CATALOG[0];

  // Outer industrial edge (cx === 0, high rz)
  if (cx === 0 && rz >= 3) {
    const pool: BuildingKind[] = ['logistics_warehouse', 'workshop_hall', 'power_substation', 'water_tower'];
    return find(pool[(seed + lIdx) % pool.length]);
  }
  // Civic & heritage boulevard near central park (cx === 2..3, rz === 0..2)
  if ((cx === 2 || cx === 3) && rz <= 2 && lIdx === 0) {
    const pool: BuildingKind[] = [
      'chorsu_bazaar',
      'mosque_domed',
      'madrasa_arch',
      'civic_center',
      'cultural_museum',
      'library_hall',
      'school_complex',
      'clinic_hospital',
    ];
    return find(pool[(seed + cx * 3 + rz * 5) % pool.length]);
  }
  // Modern business core facing riverfront avenue (rz === 0, cx === 1..4)
  if (rz === 0 && cx >= 1 && cx <= 4) {
    const pool: BuildingKind[] = [
      'office_glass_tower',
      'business_bank',
      'boutique_hotel',
      'shopping_mall',
      'tech_pavilion',
      'restaurant_cafe',
      'shop_corner',
      'residential_tower',
      'bus_terminal',
    ];
    return find(pool[(seed + lIdx * 2) % pool.length]);
  }
  // Sequential rotation across all 34 types guarantees every single BuildingKind is well represented
  const idx = _lotSeq % BUILDING_TYPE_CATALOG.length;
  _lotSeq++;
  return BUILDING_TYPE_CATALOG[idx];
}

export function generateWorldInfrastructure(
  scenario: ScenarioDefinition
): WorldInfrastructurePlan {
  const cached = INFRA_CACHE.get(scenario.id);
  if (cached) return cached;
  _lotSeq = 0;

  const terracePlan = getTownTerracePlan(scenario);
  const czMid = terracePlan.czMid;
  // Expanded twin-bank dry foothill plain: 7 cols x 6 rows per town = 60 stepped flat city blocks (all >= 340m from river!)
  const colXs = [...TOWN_TERRACE_COL_XS];
  const northRowZs = terracePlan.northRowZs;
  const southRowZs = terracePlan.southRowZs;

  const bridgeX = colXs[1]; // -290: aligned seamlessly with road column 1!
  const bridgeCrossHalf = 13.6 * 0.5 + 3.6;
  const northAbutY = Math.max(
    sampleRoadCrossSectionGradeY(bridgeX, northRowZs[0], -1, 0, bridgeCrossHalf, scenario),
    sampleRoadCrossSectionGradeY(bridgeX, northRowZs[0], 0, 1, 9.6, scenario)
  );
  const southAbutY = Math.max(
    sampleRoadCrossSectionGradeY(bridgeX, southRowZs[0], -1, 0, bridgeCrossHalf, scenario),
    sampleRoadCrossSectionGradeY(bridgeX, southRowZs[0], 0, 1, 9.6, scenario)
  );
  const bridgeDeckY = Math.max(northAbutY, southAbutY, 28) + 8.5;
  const bridgeMidZ = (northRowZs[0] + southRowZs[0]) * 0.5;
  const bridgeSpec: ValleyBridgeSpec = {
    bridgeX,
    northEndZ: northRowZs[0],
    southEndZ: southRowZs[0],
    midZ: bridgeMidZ,
    bridgeStartZ: northRowZs[0] + 12,
    bridgeEndZ: southRowZs[0] - 12,
    trussStartZ: bridgeMidZ - 180,
    trussEndZ: bridgeMidZ + 180,
    northAbutY,
    southAbutY,
    deckY: bridgeDeckY,
    widthM: 13.6,
    sidewalkWidthM: 2.5,
    deckSlabThickM: 0.72,
    trussDepthM: 3.8,
    asphaltThickM: 0.12,
  };

  const roads: RoadPolylineSpec[] = [];
  const getColWidth = (idx: number) => (idx === 1 || idx === 3 || idx === 6 ? 12.0 : 9.2);
  const getRowWidth = (idx: number) => (idx === 0 || idx === 2 || idx === 5 ? 12.0 : 9.2);

  // North Town non-rectangular organic road network (inner core + trimmed flanks + curved outer orbital ring + 2 diagonals)
  const northAveSpans: Array<[number, number]> = [
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[0], colXs[5]],
    [colXs[1] - 4, colXs[5]],
    [colXs[1] + 24, colXs[4] + 72],
  ];
  northRowZs.forEach((z, idx) => {
    const w = getRowWidth(idx);
    const [xA, xB] = northAveSpans[idx];
    roads.push(
      subdivideRoad(
        `road-north-ave-${idx}`,
        w >= 11 ? 'town_avenue' : 'town_street',
        w,
        2,
        [
          { x: xA, z },
          { x: xB, z },
        ],
        scenario,
        8,
        undefined,
        true
      )
    );
  });
  const northStSpans: Array<[number, number]> = [
    [northRowZs[3] + 6, northRowZs[0] + 8],
    [northRowZs[4] - 8, northRowZs[0] + 8],
    [northRowZs[5] - 8, northRowZs[0] + 8],
    [northRowZs[5] - 8, northRowZs[0] + 8],
    [northRowZs[5] - 8, northRowZs[0] + 8],
    [northRowZs[4] + 4, northRowZs[0] + 8],
    [northRowZs[2] - 8, northRowZs[0] + 8],
  ];
  colXs.forEach((x, idx) => {
    const w = getColWidth(idx);
    const [zA, zB] = northStSpans[idx];
    roads.push(
      subdivideRoad(
        `road-north-st-${idx}`,
        w >= 11 ? 'town_avenue' : 'town_street',
        w,
        2,
        [
          { x, z: zA },
          { x, z: zB },
        ],
        scenario,
        8,
        undefined,
        true
      )
    );
  });
  // Perimeter curved arcs connect flush into road-north-ave-5 endpoints (-266..202) and flank streets (zero parallel double roads)
  roads.push(
    subdivideRoad(
      'road-north-ring',
      'town_avenue',
      12.0,
      2,
      [
        { x: colXs[0], z: northRowZs[3] },
        { x: -426, z: -656 },
        { x: -386, z: -684 },
        { x: -332, z: -708 },
        { x: -298, z: -740 },
        { x: -278, z: -772 },
        { x: colXs[1] + 24, z: northRowZs[5] },
      ],
      scenario,
      8,
      undefined,
      true,
      true
    ),
    subdivideRoad(
      'road-north-ring-east',
      'town_avenue',
      12.0,
      2,
      [
        { x: colXs[4] + 72, z: northRowZs[5] },
        { x: 228, z: -770 },
        { x: 252, z: -738 },
        { x: colXs[5], z: northRowZs[4] },
      ],
      scenario,
      8,
      undefined,
      true,
      true
    ),
    subdivideRoad(
      'road-north-diag-w',
      'town_street',
      9.4,
      2,
      [
        { x: colXs[0], z: northRowZs[2] },
        { x: colXs[1], z: northRowZs[3] },
      ],
      scenario,
      8,
      undefined,
      true,
      false
    ),
    subdivideRoad(
      'road-north-diag-e',
      'town_street',
      9.4,
      2,
      [
        { x: colXs[5], z: northRowZs[3] },
        { x: colXs[6], z: northRowZs[2] },
      ],
      scenario,
      8,
      undefined,
      true,
      false
    )
  );

  // South Town non-rectangular organic road network (inner core + trimmed flanks + curved outer orbital ring + 2 diagonals)
  const southAveSpans: Array<[number, number]> = [
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[0] - 8, colXs[6] + 8],
    [colXs[1], colXs[6]],
    [colXs[1], colXs[5] + 2],
    [colXs[1] + 24, colXs[4] + 72],
  ];
  southRowZs.forEach((z, idx) => {
    const w = getRowWidth(idx);
    const [xA, xB] = southAveSpans[idx];
    roads.push(
      subdivideRoad(
        `road-south-ave-${idx}`,
        w >= 11 ? 'town_avenue' : 'town_street',
        w,
        2,
        [
          { x: xA, z },
          { x: xB, z },
        ],
        scenario,
        8,
        undefined,
        true
      )
    );
  });
  const southStSpans: Array<[number, number]> = [
    [southRowZs[0] - 8, southRowZs[2] + 6],
    [southRowZs[0] - 8, southRowZs[4]],
    [southRowZs[0] - 8, southRowZs[5] + 8],
    [southRowZs[0] - 8, southRowZs[5] + 8],
    [southRowZs[0] - 8, southRowZs[5] + 8],
    [southRowZs[0] - 8, southRowZs[4] - 4],
    [southRowZs[0] - 8, southRowZs[3] - 6],
  ];
  colXs.forEach((x, idx) => {
    const w = getColWidth(idx);
    const [zA, zB] = southStSpans[idx];
    roads.push(
      subdivideRoad(
        `road-south-st-${idx}`,
        w >= 11 ? 'town_avenue' : 'town_street',
        w,
        2,
        [
          { x, z: zA },
          { x, z: zB },
        ],
        scenario,
        8,
        undefined,
        true
      )
    );
  });
  // Perimeter curved arcs connect flush into road-south-ave-5 endpoints (-266..202) and flank streets (zero parallel double roads)
  roads.push(
    subdivideRoad(
      'road-south-ring-west',
      'town_avenue',
      12.0,
      2,
      [
        { x: colXs[1], z: southRowZs[4] },
        { x: -282, z: 738 },
        { x: -274, z: 768 },
        { x: colXs[1] + 24, z: southRowZs[5] },
      ],
      scenario,
      8,
      undefined,
      true,
      true
    ),
    subdivideRoad(
      'road-south-ring',
      'town_avenue',
      12.0,
      2,
      [
        { x: colXs[4] + 72, z: southRowZs[5] },
        { x: 230, z: 768 },
        { x: 254, z: 736 },
        { x: 280, z: 706 },
        { x: 320, z: 688 },
        { x: 364, z: 672 },
        { x: 392, z: 642 },
        { x: colXs[6], z: southRowZs[3] },
      ],
      scenario,
      8,
      undefined,
      true,
      true
    ),
    subdivideRoad(
      'road-south-diag-w',
      'town_street',
      9.4,
      2,
      [
        { x: colXs[0], z: southRowZs[2] },
        { x: colXs[1], z: southRowZs[3] },
      ],
      scenario,
      8,
      undefined,
      true,
      false
    ),
    subdivideRoad(
      'road-south-diag-e',
      'town_street',
      9.4,
      2,
      [
        { x: colXs[5], z: southRowZs[3] },
        { x: colXs[6], z: southRowZs[2] },
      ],
      scenario,
      8,
      undefined,
      true,
      false
    )
  );

  // Main Steel-Truss + Concrete-Deck + Asphalt Bridge connecting North and South Towns seamlessly at colXs[1] (width preserved at 13.6m)
  roads.push(
    subdivideRoad(
      'road-valley-bridge',
      'valley_bridge',
      bridgeSpec.widthM,
      2,
      [
        { x: bridgeX, z: northRowZs[0] },
        { x: bridgeX, z: southRowZs[0] },
      ],
      scenario,
      8,
      bridgeSpec,
      true
    )
  );

  // Coastal boulevards linking towns smoothly to north & south tourist beaches
  const northBeachAnchors: Vec2[] = [];
  for (let z = -1520; z <= -620; z += 180) {
    const bx = findMainlandBeachX(z, scenario, 3.8);
    if (bx !== null) {
      northBeachAnchors.push({ x: bx - 44, z });
    }
  }
  const southBeachAnchors: Vec2[] = [];
  for (let z = 620; z <= 1520; z += 180) {
    const bx = findMainlandBeachX(z, scenario, 3.8);
    if (bx !== null) {
      southBeachAnchors.push({ x: bx - 44, z });
    }
  }

  const nCoastEntry = northBeachAnchors[northBeachAnchors.length - 1] ?? { x: 475, z: -650 };
  const sCoastEntry = southBeachAnchors[0] ?? { x: 690, z: 650 };

  if (northBeachAnchors.length >= 2) {
    roads.push(
      subdivideRoad(
        'road-north-coastal-connector',
        'coastal_boulevard',
        11,
        2,
        [
          { x: colXs[colXs.length - 1], z: northRowZs[2] },
          { x: 465, z: northRowZs[2] - 28 },
          { x: 525, z: northRowZs[1] - 42 },
          nCoastEntry,
        ],
        scenario,
        8,
        undefined,
        false,
        true
      )
    );
    roads.push(
      subdivideRoad(
        'road-north-coastal-blvd',
        'coastal_boulevard',
        10.5,
        2,
        [...northBeachAnchors].reverse(),
        scenario,
        8,
        undefined,
        false,
        true
      )
    );
  }
  if (southBeachAnchors.length >= 2) {
    roads.push(
      subdivideRoad(
        'road-south-coastal-connector',
        'coastal_boulevard',
        11,
        2,
        [
          { x: colXs[colXs.length - 1], z: southRowZs[2] },
          { x: 470, z: southRowZs[2] + 45 },
          { x: 560, z: southRowZs[2] + 95 },
          sCoastEntry,
        ],
        scenario,
        8,
        undefined,
        false,
        true
      )
    );
    roads.push(
      subdivideRoad(
        'road-south-coastal-blvd',
        'coastal_boulevard',
        10.5,
        2,
        southBeachAnchors,
        scenario,
        8,
        undefined,
        false,
        true
      )
    );
  }

  // Intersections, Traffic Signals, Crosswalks, Sidewalk Graph, Bus Stops & Furniture
  const intersections: IntersectionNodeSpec[] = [];
  const crosswalks: CrosswalkSpec[] = [];
  const pedestrianNodes: PedestrianGraphNode[] = [];
  const pedestrianSegments: PedestrianGraphSegment[] = [];
  const busStops: BusStopSpec[] = [];
  const streetFurniture: StreetFurnitureSpec[] = [];
  const roadSigns: RoadSignSpec[] = [];
  const courtyardPaths: CourtyardPathSpec[] = [];
  const urbanTrees: UrbanTreeSpec[] = [];
  const parks: ParkPlazaSpec[] = [];
  const evacuationShelters: EvacuationShelterSpec[] = [];
  const buildings: BuildingLotSpec[] = [];

  const northBlockMap = new Map(terracePlan.north.map((b) => [`${b.cx}-${b.rz}`, b]));
  const southBlockMap = new Map(terracePlan.south.map((b) => [`${b.cx}-${b.rz}`, b]));

  const registerTownGraph = (
    district: 'north_town' | 'south_town',
    rowZs: number[],
    districtFlatY: number,
    blockMap: Map<string, TownBlockTerrace>,
    aveSpans: Array<[number, number]>,
    stSpans: Array<[number, number]>
  ) => {
    const cornerId = (cx: number, rz: number, sx: -1 | 1, sz: -1 | 1) =>
      `pnode-${district}-${cx}-${rz}-${sx < 0 ? 'w' : 'e'}${sz < 0 ? 'n' : 's'}`;

    const isNodeActive = (cx: number, rz: number) => {
      const [xMin, xMax] = aveSpans[rz];
      const [zA, zB] = stSpans[cx];
      const zMin = Math.min(zA, zB);
      const zMax = Math.max(zA, zB);
      const ix = colXs[cx];
      const iz = rowZs[rz];
      return ix >= xMin - 8 && ix <= xMax + 8 && iz >= zMin - 8 && iz <= zMax + 8;
    };

    const isEwEdgeActive = (cx: number, rz: number) =>
      isNodeActive(cx, rz) && isNodeActive(cx + 1, rz);

    const isNsEdgeActive = (cx: number, rz: number) =>
      isNodeActive(cx, rz) && isNodeActive(cx, rz + 1);

    for (let rz = 0; rz < rowZs.length; rz++) {
      for (let cx = 0; cx < colXs.length; cx++) {
        if (!isNodeActive(cx, rz)) continue;
        const ix = colXs[cx];
        const iz = rowZs[rz];
        const wX = getColWidth(cx);
        const wZ = getRowWidth(rz);
        const iy = sampleFootprintGradeY(ix, iz, wX * 0.5 + 3.2, wZ * 0.5 + 3.2, 0, scenario);
        const isRoundabout =
          (cx === 3 && rz === 2) || (cx === 1 && rz === 2) || (cx === 5 && rz === 2);
        const isMajor = wX >= 11 || wZ >= 11;
        const interId = `int-${district}-${cx}-${rz}`;
        const hasSignal = !isRoundabout && isMajor && (cx + rz) % 2 === 0;

        intersections.push({
          id: interId,
          district,
          x: ix,
          y: iy,
          z: iz,
          hasTrafficSignal: hasSignal,
          isRoundabout,
          roundaboutRadiusM: isRoundabout ? 11.5 : undefined,
          cycleOffsetS: (cx * 4.5 + rz * 6.0) % 28,
          cycleDurationS: 28,
          roadWidthXM: wX,
          roadWidthZM: wZ,
        });

        const offX = wX * 0.5 + 2.1;
        const offZ = wZ * 0.5 + 2.1;

        for (const sx of [-1, 1] as const) {
          for (const sz of [-1, 1] as const) {
            const nx = ix + sx * offX;
            const nz = iz + sz * offZ;
            pedestrianNodes.push({
              id: cornerId(cx, rz, sx, sz),
              zone: district,
              x: nx,
              y: Math.max(iy, sampleDryGround(nx, nz, scenario) + SOIL_BELOW_ASPHALT_M) + 0.06,
              z: nz,
              kind: 'crosswalk_end',
              intersectionId: interId,
            });
          }
        }

        const cwPairs: Array<{
          suffix: string;
          phaseAxis: 'ns' | 'ew';
          a: [(-1 | 1), (-1 | 1)];
          b: [(-1 | 1), (-1 | 1)];
        }> = [
          { suffix: 'w', phaseAxis: 'ns', a: [-1, -1], b: [-1, 1] },
          { suffix: 'e', phaseAxis: 'ns', a: [1, -1], b: [1, 1] },
          { suffix: 'n', phaseAxis: 'ew', a: [-1, -1], b: [1, -1] },
          { suffix: 's', phaseAxis: 'ew', a: [-1, 1], b: [1, 1] },
        ];
        for (const cp of cwPairs) {
          const ax = ix + cp.a[0] * offX;
          const az = iz + cp.a[1] * offZ;
          const bx = ix + cp.b[0] * offX;
          const bz = iz + cp.b[1] * offZ;
          const cwId = `cw-${district}-${cx}-${rz}-${cp.suffix}`;
          const cwMx = (ax + bx) * 0.5;
          const cwMz = (az + bz) * 0.5;
          const cwLen = Math.hypot(bx - ax, bz - az);
          const cwYaw = Math.atan2(bx - ax, bz - az);
          const cwY = Math.max(iy, sampleFootprintGradeY(cwMx, cwMz, 2.0, cwLen * 0.5, cwYaw, scenario)) + 0.04;
          crosswalks.push({
            id: cwId,
            intersectionId: interId,
            phaseAxis: cp.phaseAxis,
            ax,
            az,
            bx,
            bz,
            y: cwY,
            widthM: 3.4,
          });
          pedestrianSegments.push({
            id: `pseg-${cwId}`,
            aId: cornerId(cx, rz, cp.a[0], cp.a[1]),
            bId: cornerId(cx, rz, cp.b[0], cp.b[1]),
            lengthM: Math.hypot(bx - ax, bz - az),
            kind: 'crosswalk',
            crosswalkId: cwId,
            intersectionId: interId,
            phaseAxis: cp.phaseAxis,
          });
        }
      }
    }

    // Connect sidewalk corners along active E-W roads
    for (let rz = 0; rz < rowZs.length; rz++) {
      for (let cx = 0; cx < colXs.length - 1; cx++) {
        if (!isEwEdgeActive(cx, rz)) continue;
        for (const sz of [-1, 1] as const) {
          const aId = cornerId(cx, rz, 1, sz);
          const bId = cornerId(cx + 1, rz, -1, sz);
          const len = Math.abs(colXs[cx + 1] - colXs[cx]) - (getColWidth(cx) + getColWidth(cx + 1)) * 0.5 - 4.2;
          pedestrianSegments.push({
            id: `pseg-ew-${district}-${cx}-${rz}-${sz}`,
            aId,
            bId,
            lengthM: Math.max(10, len),
            kind: 'sidewalk',
          });
        }
        if ((rz === 0 || rz === 2 || rz === 5) && cx % 2 === 1) {
          const mx = (colXs[cx] + colXs[cx + 1]) * 0.5;
          const sideSign = district === 'north_town' ? -1 : 1;
          const mz = rowZs[rz] + sideSign * (getRowWidth(rz) * 0.5 + 2.8);
          const bsId = `bus-${district}-${cx}-${rz}`;
          busStops.push({
            id: bsId,
            district,
            x: mx,
            y: sampleFootprintGradeY(mx, mz, 3.0, 1.5, sideSign > 0 ? 0 : Math.PI, scenario, 0.06),
            z: mz,
            yawRad: sideSign > 0 ? 0 : Math.PI,
            sidewalkNodeId: cornerId(cx, rz, 1, sideSign > 0 ? 1 : -1),
          });
        }
        if (cx % 2 === 0 && isNodeActive(cx, rz)) {
          const sxPos = colXs[cx] + getColWidth(cx) * 0.5 + 1.55;
          const szPos = rowZs[rz] - (getRowWidth(rz) * 0.5 + 3.8);
          roadSigns.push({
            id: `sign-${district}-${cx}-${rz}-a`,
            district,
            kind: rz % 2 === 0 ? 'ped_crossing' : cx % 4 === 0 ? 'stop' : 'speed_40',
            x: sxPos,
            y: districtFlatY + 0.08,
            z: szPos,
            yawRad: 0,
          });
        }
        if ((cx + rz) % 2 === 1 && (rz === 0 || rz === 2)) {
          roadSigns.push({
            id: `sign-${district}-spd-${cx}-${rz}`,
            district,
            kind: cx === 1 && rz === 0 ? 'bridge_ahead' : 'speed_60',
            x: colXs[cx] - (getColWidth(cx) * 0.5 + 1.55),
            y: districtFlatY + 0.08,
            z: rowZs[rz] + (district === 'north_town' ? -16 : 16),
            yawRad: Math.PI * 0.5,
          });
        }
        if ((cx + rz) % 2 === 0) {
          const fx = colXs[cx] + 48;
          const fz = rowZs[rz] + (getRowWidth(rz) * 0.5 + 2.6);
          streetFurniture.push({
            id: `bench-${district}-${cx}-${rz}`,
            kind: 'bench',
            x: fx,
            y: sampleFootprintGradeY(fx, fz, 1.4, 0.6, 0, scenario, 0.06),
            z: fz,
            yawRad: 0,
          });
          streetFurniture.push({
            id: `bin-${district}-${cx}-${rz}`,
            kind: 'trash_bin',
            x: fx + 3.2,
            y: districtFlatY + 0.08,
            z: fz,
            yawRad: 0,
          });
        } else {
          const fx = colXs[cx] + 82;
          const fz = rowZs[rz] - (getRowWidth(rz) * 0.5 + 2.4);
          streetFurniture.push({
            id: `planter-${district}-${cx}-${rz}`,
            kind: 'planter',
            x: fx,
            y: sampleFootprintGradeY(fx, fz, 1.1, 1.1, 0, scenario, 0.06),
            z: fz,
            yawRad: 0,
          });
          if (rz % 2 === 0) {
            streetFurniture.push({
              id: `hydrant-${district}-${cx}-${rz}`,
              kind: 'hydrant',
              x: colXs[cx] + getColWidth(cx) * 0.5 + 1.65,
              y: districtFlatY + 0.08,
              z: rowZs[rz] + (getRowWidth(rz) * 0.5 + 6.5),
              yawRad: 0,
            });
          } else {
            streetFurniture.push({
              id: `bollard-${district}-${cx}-${rz}`,
              kind: 'bollard',
              x: colXs[cx] + getColWidth(cx) * 0.5 + 1.45,
              y: districtFlatY + 0.08,
              z: rowZs[rz] - (getRowWidth(rz) * 0.5 + 5.2),
              yawRad: 0,
            });
          }
        }
      }
    }

    // Connect sidewalk corners along active N-S roads
    for (let cx = 0; cx < colXs.length; cx++) {
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        if (!isNsEdgeActive(cx, rz)) continue;
        for (const sx of [-1, 1] as const) {
          const aId = cornerId(cx, rz, sx, district === 'north_town' ? -1 : 1);
          const bId = cornerId(cx, rz + 1, sx, district === 'north_town' ? 1 : -1);
          const len =
            Math.abs(rowZs[rz + 1] - rowZs[rz]) -
            (getRowWidth(rz) + getRowWidth(rz + 1)) * 0.5 -
            4.2;
          pedestrianSegments.push({
            id: `pseg-ns-${district}-${cx}-${rz}-${sx}`,
            aId,
            bId,
            lengthM: Math.max(10, len),
            kind: 'sidewalk',
          });
        }
      }
    }

    // Populate active polygonal blocks only (omitting outer carved corners for asymmetric urban form)
    let blockCounter = 0;
    for (let cx = 0; cx < colXs.length - 1; cx++) {
      const x0 = colXs[cx];
      const x1 = colXs[cx + 1];
      const blockW = x1 - x0 - (getColWidth(cx) + getColWidth(cx + 1)) * 0.5 - 10;
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        const blockSpec = blockMap.get(`${cx}-${rz}`);
        if (!blockSpec) continue;

        const z0 = rowZs[rz];
        const z1 = rowZs[rz + 1];
        const centerX = (x0 + x1) * 0.5;
        const centerZ = (z0 + z1) * 0.5;
        const zDir = z1 > z0 ? 1 : -1;
        const blockD = Math.abs(z1 - z0) - (getRowWidth(rz) + getRowWidth(rz + 1)) * 0.5 - 10;

        // Reserve Central Park & Fountain Plaza block (cx === 2, rz === 1)
        if (cx === 2 && rz === 1) {
          const py = sampleCircleGradeY(centerX, centerZ, 34, scenario, 0.04);
          parks.push({
            id: `park-${district}`,
            district,
            x: centerX,
            y: py,
            z: centerZ,
            radiusM: 34,
          });
          const pavMeta = BUILDING_TYPE_CATALOG.find((m) => m.kind === 'park_pavilion')!;
          buildings.push(
            makeBuildingLot(
              `bldg-${district}-park-pavilion`,
              district,
              pavMeta,
              centerX - 38,
              centerZ,
              0,
              blockCounter + 3,
              scenario,
              14,
              14
            )
          );
          const choyMeta = BUILDING_TYPE_CATALOG.find((m) => m.kind === 'choyxona')!;
          buildings.push(
            makeBuildingLot(
              `bldg-${district}-park-choyxona`,
              district,
              choyMeta,
              centerX + 40,
              centerZ,
              Math.PI,
              blockCounter + 7,
              scenario,
              18,
              15
            )
          );
          blockCounter++;
          continue;
        }

        // Reserve High-Ground Evacuation Shelter & Civic Plaza block (cx === 1, rz === 4)
        if (cx === 1 && rz === 4) {
          const sy = sampleCircleGradeY(centerX, centerZ, 28, scenario, 0.04);
          const shelterNodeId = `pnode-shelter-${district}`;
          pedestrianNodes.push({
            id: shelterNodeId,
            zone: district,
            x: centerX,
            y: sy,
            z: centerZ,
            kind: 'shelter',
          });
          pedestrianSegments.push({
            id: `pseg-shelter-${district}-a`,
            aId: shelterNodeId,
            bId: cornerId(cx, rz, 1, district === 'north_town' ? -1 : 1),
            lengthM: Math.hypot(centerX - x0, centerZ - z0),
            kind: 'plaza_walk',
          });
          evacuationShelters.push({
            id: `shelter-${district}`,
            zone: district,
            label: district === 'north_town' ? 'Shimoliy Boshpana' : 'Janubiy Boshpana',
            x: centerX,
            y: sy,
            z: centerZ,
            radiusM: 28,
            sidewalkNodeId: shelterNodeId,
          });
          const shMeta = BUILDING_TYPE_CATALOG.find((m) => m.kind === 'evacuation_shelter')!;
          buildings.push(
            makeBuildingLot(
              `bldg-${district}-evac-shelter`,
              district,
              shMeta,
              centerX + 10,
              centerZ + zDir * 14,
              zDir > 0 ? Math.PI : 0,
              blockCounter + 5,
              scenario,
              30,
              18
            )
          );
          const clMeta = BUILDING_TYPE_CATALOG.find((m) => m.kind === 'clinic_hospital')!;
          buildings.push(
            makeBuildingLot(
              `bldg-${district}-evac-clinic`,
              district,
              clMeta,
              centerX - 18,
              centerZ - zDir * 14,
              0,
              blockCounter + 9,
              scenario,
              24,
              16
            )
          );
          blockCounter++;
          continue;
        }

        // Dense polygonal lots (check rotated footprints cleanly against block.polygonVertices!)
        const lotOffsetsX = [-blockW * 0.34, 0, blockW * 0.34];
        const lotOffsetsZ = [-blockD * 0.27, blockD * 0.27];
        const maxLotW = 34;
        const maxLotD = 23;
        const blockPoly = blockSpec.polygonVertices;
        const isChamferedCornerBlock = (blockPoly?.length ?? 4) !== 4 ||
          (district === 'north_town' && ((cx === 0 && rz === 3) || (cx === 4 && rz === 4) || (cx === 5 && rz === 2))) ||
          (district === 'south_town' && ((cx === 0 && rz === 2) || (cx === 5 && rz === 3) || (cx === 4 && rz === 4)));

        let lIdx = 0;
        for (const ox of lotOffsetsX) {
          for (const oz of lotOffsetsZ) {
            const bx = centerX + ox;
            const bz = centerZ + oz;
            const localCz = macroRiverCenterZ(bx, scenario.id);
            if (Math.abs(bz - localCz) < 318) continue;

            const seed =
              blockCounter * 23 + lIdx * 11 + (district === 'north_town' ? 3 : 17);
            const meta = pickDistrictBuildingMeta(cx, rz, lIdx, seed);
            let yaw = oz < 0 ? Math.PI : 0;
            if (isChamferedCornerBlock && ((oz < 0 && district === 'north_town') || (oz > 0 && district === 'south_town'))) {
              yaw += (cx <= 1 ? 0.38 : -0.38);
            }

            const bldg = makeBuildingLot(
              `bldg-${district}-${cx}-${rz}-${lIdx}`,
              district,
              meta,
              bx,
              bz,
              yaw,
              seed,
              scenario,
              maxLotW,
              maxLotD
            );
            if (blockPoly) {
              const hw = bldg.widthM * 0.5;
              const hd = bldg.depthM * 0.5;
              const c = Math.cos(bldg.yawRad);
              const s = Math.sin(bldg.yawRad);
              let allInside = true;
              for (const [lx, lz] of [
                [-hw, -hd],
                [hw, -hd],
                [-hw, hd],
                [hw, hd],
              ]) {
                if (!isPointInPolygonXZ(bldg.x + lx * c + lz * s, bldg.z - lx * s + lz * c, blockPoly)) {
                  allInside = false;
                  break;
                }
              }
              if (!allInside) {
                lIdx++;
                continue;
              }
            }
            const ringDiagRoads = roads.filter((r) => r.id.includes('-ring') || r.id.includes('-diag-'));
            if (!isFootprintClearOfRoads(bldg.x, bldg.z, bldg.widthM * 0.5, bldg.depthM * 0.5, bldg.yawRad, ringDiagRoads, 4.2)) {
              lIdx++;
              continue;
            }
            buildings.push(bldg);

            // Paved courtyard entry walkway connecting building street portal to sidewalk
            const minZBlk = Math.min(z0, z1);
            const maxZBlk = Math.max(z0, z1);
            const wMinZ = z0 <= z1 ? getRowWidth(rz) : getRowWidth(rz + 1);
            const wMaxZ = z0 <= z1 ? getRowWidth(rz + 1) : getRowWidth(rz);
            const onMinSide = oz < 0;
            const bldgFrontZ = onMinSide ? bz - bldg.depthM * 0.5 : bz + bldg.depthM * 0.5;
            const walkEdgeZ = onMinSide
              ? minZBlk + wMinZ * 0.5 + 3.2
              : maxZBlk - wMaxZ * 0.5 - 3.2;
            const pathLen = Math.abs(bldgFrontZ - walkEdgeZ);
            if (pathLen > 1.2 && !isChamferedCornerBlock) {
              courtyardPaths.push({
                id: `cpath-${district}-${cx}-${rz}-${lIdx}`,
                district,
                x: bx,
                y: districtFlatY + 0.045,
                z: (bldgFrontZ + walkEdgeZ) * 0.5,
                widthM: 3.4,
                lengthM: pathLen + 1.2,
                yawRad: 0,
              });
            }
            lIdx++;
          }
        }

        if (!isChamferedCornerBlock) {
          courtyardPaths.push({
            id: `cpath-spine-${district}-${cx}-${rz}`,
            district,
            x: centerX,
            y: districtFlatY + 0.04,
            z: centerZ,
            widthM: 3.6,
            lengthM: blockW * 0.82,
            yawRad: Math.PI * 0.5,
          });
        }

        const ringDiagRoadsInner = roads.filter((r) => r.id.includes('-ring') || r.id.includes('-diag-'));
        if (
          (blockCounter % 2 === 1 || !isChamferedCornerBlock) &&
          (!blockPoly || isPointInPolygonXZ(centerX, centerZ, blockPoly))
        ) {
          const cxSub = centerX + (blockCounter % 4 === 1 ? -18 : 18);
          const czSub = centerZ;
          if (isFootprintClearOfRoads(cxSub, czSub, 5.25, 4.5, 0, ringDiagRoadsInner, 4.0)) {
            const kioskMeta =
              blockCounter % 4 === 1 || blockCounter % 4 === 0
                ? BUILDING_TYPE_CATALOG.find((m) => m.kind === 'choyxona')!
                : BUILDING_TYPE_CATALOG.find((m) => m.kind === 'power_substation')!;
            buildings.push(
              makeBuildingLot(
                `bldg-${district}-${cx}-${rz}-inner`,
                district,
                kioskMeta,
                cxSub,
                czSub,
                0,
                blockCounter * 7 + 13,
                scenario,
                10.5,
                9.0
              )
            );
          }
        }

        blockCounter++;
      }
    }
  };

  registerTownGraph('north_town', northRowZs, terracePlan.northFlatY, northBlockMap, northAveSpans, northStSpans);
  registerTownGraph('south_town', southRowZs, terracePlan.southFlatY, southBlockMap, southAveSpans, southStSpans);

  // Bridge approach warning & speed signs on North & South approaches
  roadSigns.push(
    {
      id: 'sign-bridge-north-w',
      district: 'bridge',
      kind: 'bridge_ahead',
      x: bridgeX - (bridgeSpec.widthM * 0.5 + 1.6),
      y: terracePlan.northFlatY + 0.08,
      z: northRowZs[0] + 6,
      yawRad: 0,
    },
    {
      id: 'sign-bridge-north-e',
      district: 'bridge',
      kind: 'speed_40',
      x: bridgeX + (bridgeSpec.widthM * 0.5 + 1.6),
      y: terracePlan.northFlatY + 0.08,
      z: northRowZs[0] + 6,
      yawRad: Math.PI,
    },
    {
      id: 'sign-bridge-south-e',
      district: 'bridge',
      kind: 'bridge_ahead',
      x: bridgeX + (bridgeSpec.widthM * 0.5 + 1.6),
      y: terracePlan.southFlatY + 0.08,
      z: southRowZs[0] - 6,
      yawRad: Math.PI,
    },
    {
      id: 'sign-bridge-south-w',
      district: 'bridge',
      kind: 'speed_40',
      x: bridgeX - (bridgeSpec.widthM * 0.5 + 1.6),
      y: terracePlan.southFlatY + 0.08,
      z: southRowZs[0] - 6,
      yawRad: 0,
    }
  );

  // Collision-free Urban Trees along sidewalks, avenues, and block courtyards
  const URBAN_TREE_TINTS: Record<UrbanTreeSpecies, string[]> = {
    plane_tree: ['#3c7a3e', '#488746', '#356c37'],
    poplar: ['#4d8842', '#5b9448', '#42783a'],
    cypress: ['#28563a', '#2e6341', '#234c33'],
    ornamental: ['#5d954b', '#6da155', '#4c8441'],
  };
  const isClearForUrbanTree = (tx: number, tz: number, district: 'north_town' | 'south_town') => {
    const envelope = district === 'north_town' ? terracePlan.northEnvelope : terracePlan.southEnvelope;
    if (!isPointInPolygonXZ(tx, tz, envelope)) return false;

    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      const clearSq = (road.widthM * 0.5 + 1.35) * (road.widthM * 0.5 + 1.35);
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-4) continue;
        const t = Math.max(0, Math.min(1, ((tx - a.x) * dx + (tz - a.z) * dz) / lenSq));
        const qx = a.x + dx * t;
        const qz = a.z + dz * t;
        if ((tx - qx) * (tx - qx) + (tz - qz) * (tz - qz) < clearSq) {
          return false;
        }
      }
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.district !== district) continue;
      const dx = tx - b.x;
      const dz = tz - b.z;
      if (Math.abs(dx) > 36 || Math.abs(dz) > 36) continue;
      const c = Math.cos(-b.yawRad);
      const s = Math.sin(-b.yawRad);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) < b.widthM * 0.5 + 2.2 && Math.abs(lz) < b.depthM * 0.5 + 2.2) {
        return false;
      }
    }
    for (let i = 0; i < busStops.length; i++) {
      const bs = busStops[i];
      if (bs.district !== district) continue;
      if (Math.hypot(tx - bs.x, tz - bs.z) < 7.0) return false;
    }
    for (let i = 0; i < courtyardPaths.length; i++) {
      const cp = courtyardPaths[i];
      if (cp.district !== district) continue;
      const hw = (cp.yawRad === 0 ? cp.widthM : cp.lengthM) * 0.5 + 1.2;
      const hd = (cp.yawRad === 0 ? cp.lengthM : cp.widthM) * 0.5 + 1.2;
      if (Math.abs(tx - cp.x) < hw && Math.abs(tz - cp.z) < hd) return false;
    }
    return true;
  };

  const addTownTrees = (
    district: 'north_town' | 'south_town',
    rowZs: number[],
    districtFlatY: number,
    blockMap: Map<string, TownBlockTerrace>
  ) => {
    const speciesPool: UrbanTreeSpecies[] = ['plane_tree', 'poplar', 'cypress', 'ornamental'];
    // 1. Avenue & Street sidewalk planter pockets (away from corners & crosswalks)
    for (let rz = 0; rz < rowZs.length; rz++) {
      const rw = getRowWidth(rz);
      for (let cx = 0; cx < colXs.length - 1; cx++) {
        if (!blockMap.has(`${cx}-${rz}`) && !blockMap.has(`${cx}-${rz - 1}`)) continue;
        const xA = colXs[cx] + getColWidth(cx) * 0.5 + 16;
        const xB = colXs[cx + 1] - getColWidth(cx + 1) * 0.5 - 16;
        for (let step = 0; step < 3; step++) {
          const tx = xA + ((xB - xA) * (step + 0.35)) / 3;
          for (const side of [-1, 1] as const) {
            const tz = rowZs[rz] + side * (rw * 0.5 + 2.35);
            if (!isClearForUrbanTree(tx, tz, district)) continue;
            const hSeed = Math.abs(cx * 31 + rz * 17 + step * 7 + (side > 0 ? 5 : 11));
            const species = speciesPool[hSeed % speciesPool.length];
            const tints = URBAN_TREE_TINTS[species];
            const heightM = species === 'poplar' ? 11.5 + (hSeed % 4) : 7.8 + (hSeed % 3);
            urbanTrees.push({
              id: `utree-st-${district}-${cx}-${rz}-${step}-${side > 0 ? 's' : 'n'}`,
              district,
              species,
              x: tx,
              y: districtFlatY + 0.08,
              z: tz,
              heightM,
              crownRadiusM: species === 'cypress' ? 1.55 : species === 'poplar' ? 1.85 : 2.85,
              yawRad: (hSeed * 1.37) % (Math.PI * 2),
              tintHex: tints[hSeed % tints.length],
            });
          }
        }
      }
    }

    // 2. North-South boulevard edge trees along active avenues (colXs[1], colXs[3], colXs[6])
    for (const cx of [1, 3, 6]) {
      const cw = getColWidth(cx);
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        if (!blockMap.has(`${cx}-${rz}`) && !blockMap.has(`${cx - 1}-${rz}`)) continue;
        const zLo = Math.min(rowZs[rz], rowZs[rz + 1]) + 15;
        const zHi = Math.max(rowZs[rz], rowZs[rz + 1]) - 15;
        for (let step = 0; step < 2; step++) {
          const tz = zLo + ((zHi - zLo) * (step + 0.5)) / 2;
          for (const side of [-1, 1] as const) {
            const tx = colXs[cx] + side * (cw * 0.5 + 2.35);
            if (!isClearForUrbanTree(tx, tz, district)) continue;
            const hSeed = Math.abs(cx * 19 + rz * 29 + step * 13 + (side > 0 ? 3 : 9));
            const species = speciesPool[(hSeed + 1) % speciesPool.length];
            const tints = URBAN_TREE_TINTS[species];
            urbanTrees.push({
              id: `utree-ns-${district}-${cx}-${rz}-${step}-${side > 0 ? 'e' : 'w'}`,
              district,
              species,
              x: tx,
              y: districtFlatY + 0.08,
              z: tz,
              heightM: species === 'poplar' ? 11.0 + (hSeed % 3) : 7.6 + (hSeed % 3),
              crownRadiusM: species === 'cypress' ? 1.5 : 2.75,
              yawRad: (hSeed * 0.91) % (Math.PI * 2),
              tintHex: tints[hSeed % tints.length],
            });
          }
        }
      }
    }

    // 3. Block courtyard shade trees between active building lots
    for (let cx = 0; cx < colXs.length - 1; cx++) {
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        if (!blockMap.has(`${cx}-${rz}`)) continue;
        const centerX = (colXs[cx] + colXs[cx + 1]) * 0.5;
        const centerZ = (rowZs[rz] + rowZs[rz + 1]) * 0.5;
        const offsets = [
          [-34, -6],
          [0, 6],
          [34, -6],
          [-20, 6],
          [20, -6],
        ];
        offsets.forEach(([ox, oz], idx) => {
          const tx = centerX + ox;
          const tz = centerZ + oz;
          if (!isClearForUrbanTree(tx, tz, district)) return;
          const hSeed = Math.abs(cx * 23 + rz * 41 + idx * 17);
          const species = speciesPool[hSeed % speciesPool.length];
          const tints = URBAN_TREE_TINTS[species];
          urbanTrees.push({
            id: `utree-yd-${district}-${cx}-${rz}-${idx}`,
            district,
            species,
            x: tx,
            y: districtFlatY + 0.04,
            z: tz,
            heightM: species === 'poplar' ? 12.2 : 8.4 + (hSeed % 3),
            crownRadiusM: species === 'cypress' ? 1.6 : 3.05,
            yawRad: (hSeed * 1.19) % (Math.PI * 2),
            tintHex: tints[hSeed % tints.length],
          });
        });
      }
    }
  };

  addTownTrees('north_town', northRowZs, terracePlan.northFlatY, northBlockMap);
  addTownTrees('south_town', southRowZs, terracePlan.southFlatY, southBlockMap);

  // Connect North & South bank sidewalks across both raised bridge walkways
  for (const sx of [-1, 1] as const) {
    const startNodeId = `pnode-north_town-1-0-${sx < 0 ? 'w' : 'e'}s`;
    const endNodeId = `pnode-south_town-1-0-${sx < 0 ? 'w' : 'e'}n`;
    const startNode = pedestrianNodes.find((n) => n.id === startNodeId);
    const endNode = pedestrianNodes.find((n) => n.id === endNodeId);
    if (startNode && endNode) {
      const sideX = bridgeX + sx * (bridgeSpec.widthM * 0.5 + bridgeSpec.sidewalkWidthM * 0.5 + 0.3);
      const zFrom = startNode.z + 10;
      const zTo = endNode.z - 10;
      const span = Math.max(40, zTo - zFrom);
      const steps = Math.max(12, Math.ceil(span / 24));
      let prevId = startNode.id;
      let prevX = startNode.x;
      let prevZ = startNode.z;
      for (let s = 0; s <= steps; s++) {
        const z = zFrom + (span * s) / steps;
        const groundY = sampleRoadCrossSectionGradeY(sideX, z, 1, 0, 1.5, scenario);
        const y = sampleValleyBridgeDeckY(z, groundY, bridgeSpec) + 0.16;
        const nodeId = `pnode-bridge-${sx < 0 ? 'w' : 'e'}-${s}`;
        pedestrianNodes.push({
          id: nodeId,
          zone: s <= steps * 0.5 ? 'north_town' : 'south_town',
          x: sideX,
          y,
          z,
          kind: 'sidewalk',
        });
        pedestrianSegments.push({
          id: `pseg-bridge-${sx < 0 ? 'w' : 'e'}-${s}`,
          aId: prevId,
          bId: nodeId,
          lengthM: Math.hypot(sideX - prevX, z - prevZ),
          kind: 'sidewalk',
        });
        prevId = nodeId;
        prevX = sideX;
        prevZ = z;
      }
      pedestrianSegments.push({
        id: `pseg-bridge-${sx < 0 ? 'w' : 'e'}-end`,
        aId: prevId,
        bId: endNode.id,
        lengthM: Math.hypot(endNode.x - prevX, endNode.z - prevZ),
        kind: 'sidewalk',
      });
    }
  }

  // Build all 7 Traffic Loops strictly stitched from REAL generated asphalt RoadPolylineSpec points (0 off-asphalt drift!)
  const roadMap = new Map<string, RoadPolylineSpec>();
  for (const r of roads) roadMap.set(r.id, r);

  const trafficLoops: TrafficLoopSpec[] = [
    buildTrafficLoopFromRoadSegments(
      'loop-valley-grand',
      "Vodiy & Ko'prik Magistrali",
      'valley_grand_loop',
      roadMap,
      [
        { roadId: 'road-north-ave-0', fromXZ: { x: bridgeX, z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[0] } },
        { roadId: 'road-north-st-6', fromXZ: { x: colXs[6], z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[2] } },
        { roadId: 'road-north-ave-2', fromXZ: { x: colXs[6], z: northRowZs[2] }, toXZ: { x: colXs[3], z: northRowZs[2] } },
        { roadId: 'road-north-st-3', fromXZ: { x: colXs[3], z: northRowZs[2] }, toXZ: { x: colXs[3], z: northRowZs[0] } },
        { roadId: 'road-north-ave-0', fromXZ: { x: colXs[3], z: northRowZs[0] }, toXZ: { x: bridgeX, z: northRowZs[0] } },
        { roadId: 'road-valley-bridge', fromXZ: { x: bridgeX, z: northRowZs[0] }, toXZ: { x: bridgeX, z: southRowZs[0] } },
        { roadId: 'road-south-ave-0', fromXZ: { x: bridgeX, z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[0] } },
        { roadId: 'road-south-st-6', fromXZ: { x: colXs[6], z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[2] } },
        { roadId: 'road-south-ave-2', fromXZ: { x: colXs[6], z: southRowZs[2] }, toXZ: { x: colXs[3], z: southRowZs[2] } },
        { roadId: 'road-south-st-3', fromXZ: { x: colXs[3], z: southRowZs[2] }, toXZ: { x: colXs[3], z: southRowZs[0] } },
        { roadId: 'road-south-ave-0', fromXZ: { x: colXs[3], z: southRowZs[0] }, toXZ: { x: bridgeX, z: southRowZs[0] } },
        { roadId: 'road-valley-bridge', fromXZ: { x: bridgeX, z: southRowZs[0] }, toXZ: { x: bridgeX, z: northRowZs[0] } },
      ],
      false,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-north-town',
      'Shimoliy G‘arbiy Halqa',
      'north_town_loop',
      roadMap,
      [
        { roadId: 'road-north-ave-0', fromXZ: { x: colXs[0], z: northRowZs[0] }, toXZ: { x: colXs[3], z: northRowZs[0] } },
        { roadId: 'road-north-st-3', fromXZ: { x: colXs[3], z: northRowZs[0] }, toXZ: { x: colXs[3], z: northRowZs[5] } },
        { roadId: 'road-north-ave-5', fromXZ: { x: colXs[3], z: northRowZs[5] }, toXZ: { x: colXs[2], z: northRowZs[5] } },
        { roadId: 'road-north-st-2', fromXZ: { x: colXs[2], z: northRowZs[5] }, toXZ: { x: colXs[2], z: northRowZs[4] } },
        { roadId: 'road-north-ave-4', fromXZ: { x: colXs[2], z: northRowZs[4] }, toXZ: { x: colXs[1], z: northRowZs[4] } },
        { roadId: 'road-north-st-1', fromXZ: { x: colXs[1], z: northRowZs[4] }, toXZ: { x: colXs[1], z: northRowZs[3] } },
        { roadId: 'road-north-diag-w', fromXZ: { x: colXs[1], z: northRowZs[3] }, toXZ: { x: colXs[0], z: northRowZs[2] } },
        { roadId: 'road-north-st-0', fromXZ: { x: colXs[0], z: northRowZs[2] }, toXZ: { x: colXs[0], z: northRowZs[0] } },
      ],
      false,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-north-east',
      'Shimoliy Sharqiy Halqa',
      'north_east_loop',
      roadMap,
      [
        { roadId: 'road-north-ave-0', fromXZ: { x: colXs[3], z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[0] } },
        { roadId: 'road-north-st-6', fromXZ: { x: colXs[6], z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[2] } },
        { roadId: 'road-north-diag-e', fromXZ: { x: colXs[6], z: northRowZs[2] }, toXZ: { x: colXs[5], z: northRowZs[3] } },
        { roadId: 'road-north-st-5', fromXZ: { x: colXs[5], z: northRowZs[3] }, toXZ: { x: colXs[5], z: northRowZs[4] } },
        { roadId: 'road-north-ave-4', fromXZ: { x: colXs[5], z: northRowZs[4] }, toXZ: { x: colXs[4], z: northRowZs[4] } },
        { roadId: 'road-north-st-4', fromXZ: { x: colXs[4], z: northRowZs[4] }, toXZ: { x: colXs[4], z: northRowZs[5] } },
        { roadId: 'road-north-ave-5', fromXZ: { x: colXs[4], z: northRowZs[5] }, toXZ: { x: colXs[3], z: northRowZs[5] } },
        { roadId: 'road-north-st-3', fromXZ: { x: colXs[3], z: northRowZs[5] }, toXZ: { x: colXs[3], z: northRowZs[0] } },
      ],
      false,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-south-town',
      'Janubiy G‘arbiy Halqa',
      'south_town_loop',
      roadMap,
      [
        { roadId: 'road-south-ave-0', fromXZ: { x: colXs[0], z: southRowZs[0] }, toXZ: { x: colXs[3], z: southRowZs[0] } },
        { roadId: 'road-south-st-3', fromXZ: { x: colXs[3], z: southRowZs[0] }, toXZ: { x: colXs[3], z: southRowZs[5] } },
        { roadId: 'road-south-ave-5', fromXZ: { x: colXs[3], z: southRowZs[5] }, toXZ: { x: colXs[2], z: southRowZs[5] } },
        { roadId: 'road-south-st-2', fromXZ: { x: colXs[2], z: southRowZs[5] }, toXZ: { x: colXs[2], z: southRowZs[4] } },
        { roadId: 'road-south-ave-4', fromXZ: { x: colXs[2], z: southRowZs[4] }, toXZ: { x: colXs[1], z: southRowZs[4] } },
        { roadId: 'road-south-st-1', fromXZ: { x: colXs[1], z: southRowZs[4] }, toXZ: { x: colXs[1], z: southRowZs[3] } },
        { roadId: 'road-south-diag-w', fromXZ: { x: colXs[1], z: southRowZs[3] }, toXZ: { x: colXs[0], z: southRowZs[2] } },
        { roadId: 'road-south-st-0', fromXZ: { x: colXs[0], z: southRowZs[2] }, toXZ: { x: colXs[0], z: southRowZs[0] } },
      ],
      false,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-south-east',
      'Janubiy Sharqiy Halqa',
      'south_east_loop',
      roadMap,
      [
        { roadId: 'road-south-ave-0', fromXZ: { x: colXs[3], z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[0] } },
        { roadId: 'road-south-st-6', fromXZ: { x: colXs[6], z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[2] } },
        { roadId: 'road-south-diag-e', fromXZ: { x: colXs[6], z: southRowZs[2] }, toXZ: { x: colXs[5], z: southRowZs[3] } },
        { roadId: 'road-south-st-5', fromXZ: { x: colXs[5], z: southRowZs[3] }, toXZ: { x: colXs[5], z: southRowZs[4] } },
        { roadId: 'road-south-ave-4', fromXZ: { x: colXs[5], z: southRowZs[4] }, toXZ: { x: colXs[4], z: southRowZs[4] } },
        { roadId: 'road-south-st-4', fromXZ: { x: colXs[4], z: southRowZs[4] }, toXZ: { x: colXs[4], z: southRowZs[5] } },
        { roadId: 'road-south-ave-5', fromXZ: { x: colXs[4], z: southRowZs[5] }, toXZ: { x: colXs[3], z: southRowZs[5] } },
        { roadId: 'road-south-st-3', fromXZ: { x: colXs[3], z: southRowZs[5] }, toXZ: { x: colXs[3], z: southRowZs[0] } },
      ],
      false,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-north-coast',
      'Shimoliy Sohil Kurort Yo‘li',
      'north_coast_shuttle',
      roadMap,
      [
        { roadId: 'road-north-coastal-connector' },
        { roadId: 'road-north-coastal-blvd' },
        { roadId: 'road-north-coastal-blvd', reverse: true },
        { roadId: 'road-north-coastal-connector', reverse: true },
        { roadId: 'road-north-ave-2', fromXZ: { x: colXs[6], z: northRowZs[2] }, toXZ: { x: colXs[5], z: northRowZs[2] } },
        { roadId: 'road-north-st-5', fromXZ: { x: colXs[5], z: northRowZs[2] }, toXZ: { x: colXs[5], z: northRowZs[0] } },
        { roadId: 'road-north-ave-0', fromXZ: { x: colXs[5], z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[0] } },
        { roadId: 'road-north-st-6', fromXZ: { x: colXs[6], z: northRowZs[0] }, toXZ: { x: colXs[6], z: northRowZs[2] } },
      ],
      true,
      intersections,
      crosswalks
    ),
    buildTrafficLoopFromRoadSegments(
      'loop-south-coast',
      'Janubiy Sohil Kurort Yo‘li',
      'south_coast_shuttle',
      roadMap,
      [
        { roadId: 'road-south-coastal-connector' },
        { roadId: 'road-south-coastal-blvd' },
        { roadId: 'road-south-coastal-blvd', reverse: true },
        { roadId: 'road-south-coastal-connector', reverse: true },
        { roadId: 'road-south-ave-2', fromXZ: { x: colXs[6], z: southRowZs[2] }, toXZ: { x: colXs[5], z: southRowZs[2] } },
        { roadId: 'road-south-st-5', fromXZ: { x: colXs[5], z: southRowZs[2] }, toXZ: { x: colXs[5], z: southRowZs[0] } },
        { roadId: 'road-south-ave-0', fromXZ: { x: colXs[5], z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[0] } },
        { roadId: 'road-south-st-6', fromXZ: { x: colXs[6], z: southRowZs[0] }, toXZ: { x: colXs[6], z: southRowZs[2] } },
      ],
      true,
      intersections,
      crosswalks
    ),
  ];

  // Coastal Resort Structures + Rich Tourist Infrastructure + Boardwalk & Promenade Graph
  const coastalFacilities: CoastalFacilitySpec[] = [];

  const populateMainlandBeach = (
    zone: 'north_beach' | 'south_beach',
    zStart: number,
    zEnd: number,
    stepZ: number
  ) => {
    let idx = 0;
    let prevNodeId: string | null = null;
    for (let z = zStart; z <= zEnd; z += stepZ) {
      const shoreX = findMainlandBeachX(z, scenario, 2.2);
      if (shoreX === null) continue;

      const promX = shoreX - 18;
      const esplanadeX = promX - 8.5;
      const nextShoreX = findMainlandBeachX(z + stepZ, scenario, 2.2) ?? shoreX;
      const yaw = Math.atan2(nextShoreX - shoreX, stepZ);
      const promY = sampleFootprintGradeY(promX, z, 4.4, (stepZ + 4) * 0.5, yaw, scenario, 0.2);

      const nodeId = `pnode-bw-${zone}-${idx}`;
      pedestrianNodes.push({
        id: nodeId,
        zone,
        x: promX,
        y: promY + 0.25,
        z,
        kind: 'boardwalk',
      });
      if (prevNodeId) {
        const prev = pedestrianNodes[pedestrianNodes.length - 2];
        pedestrianSegments.push({
          id: `pseg-bw-${zone}-${idx}`,
          aId: prevNodeId,
          bId: nodeId,
          lengthM: Math.hypot(promX - prev.x, z - prev.z),
          kind: 'boardwalk',
        });
      }
      prevNodeId = nodeId;

      coastalFacilities.push({
        id: `boardwalk-${zone}-${idx}`,
        zone,
        kind: 'boardwalk_deck',
        x: promX,
        y: promY,
        z,
        widthM: 8.5,
        depthM: stepZ + 4,
        heightM: 0.55,
        yawRad: yaw,
        colorHex: '#9C734B',
      });

      // Landscaped stone coastal promenade running parallel behind timber boardwalk
      coastalFacilities.push({
        id: `promenade-${zone}-${idx}`,
        zone,
        kind: 'coastal_promenade',
        x: esplanadeX,
        y: sampleFootprintGradeY(esplanadeX, z, 3.8, (stepZ + 4) * 0.5, yaw, scenario, 0.24),
        z,
        widthM: 7.4,
        depthM: stepZ + 4,
        heightM: 0.42,
        yawRad: yaw,
        colorHex: '#D8CFC0',
      });

      // Multi-story Resort Hotels with ocean terraces & pool courtyards
      if (idx === 2 || idx === 8) {
        const hotelX = promX - 24;
        const hotelW = 28;
        const hotelD = 22;
        coastalFacilities.push({
          id: `hotel-${zone}-${idx}`,
          zone,
          kind: 'resort_hotel',
          x: hotelX,
          y: sampleFootprintGradeY(hotelX, z, hotelW * 0.5 + 1.0, hotelD * 0.5 + 1.0, yaw, scenario, 0.28),
          z,
          widthM: hotelW,
          depthM: hotelD,
          heightM: 21.0,
          yawRad: yaw,
          colorHex: idx === 2 ? '#F6EFE2' : '#EAE4D7',
        });
      } else if (idx % 2 === 0) {
        const shopX = promX - 15;
        const venueW = idx % 4 === 0 ? 18 : 14;
        const venueD = 12;
        coastalFacilities.push({
          id: `shop-${zone}-${idx}`,
          zone,
          kind: idx % 4 === 0 ? 'beach_cafe' : 'beach_shop',
          x: shopX,
          y: sampleFootprintGradeY(shopX, z, venueW * 0.5 + 0.9, venueD * 0.5 + 0.9, yaw, scenario, 0.2),
          z,
          widthM: venueW,
          depthM: venueD,
          heightM: 5.2,
          yawRad: yaw,
          colorHex: idx % 4 === 0 ? '#F4EFE6' : MODERN_ACCENTS[idx % MODERN_ACCENTS.length],
        });
      }

      // Beach volleyball sand courts
      if (idx === 4 || idx === 7) {
        const vbX = shoreX - 10;
        coastalFacilities.push({
          id: `volleyball-${zone}-${idx}`,
          zone,
          kind: 'beach_volleyball',
          x: vbX,
          y: sampleFootprintGradeY(vbX, z, 9.2, 5.2, yaw, scenario, 0.14),
          z,
          widthM: 18,
          depthM: 10,
          heightM: 2.4,
          yawRad: yaw,
          colorHex: '#E8C58E',
        });
      }

      // VIP coastal cabana rows overlooking beach
      if (idx === 1 || idx === 6 || idx === 10) {
        const cabX = shoreX - 11.5;
        coastalFacilities.push({
          id: `cabana-${zone}-${idx}`,
          zone,
          kind: 'cabana_row',
          x: cabX,
          y: sampleFootprintGradeY(cabX, z, 8.2, 3.4, yaw, scenario, 0.16),
          z,
          widthM: 16,
          depthM: 6,
          heightM: 3.4,
          yawRad: yaw,
          colorHex: '#F8FAFC',
        });
      }

      if (idx === 3 || idx === 9) {
        const lgX = shoreX - 7;
        coastalFacilities.push({
          id: `lifeguard-${zone}-${idx}`,
          zone,
          kind: 'lifeguard_tower',
          x: lgX,
          y: sampleFootprintGradeY(lgX, z, 2.5, 2.5, yaw, scenario, 0.12),
          z,
          widthM: 4.5,
          depthM: 4.5,
          heightM: 7.2,
          yawRad: yaw,
          colorHex: '#F3F4F6',
        });
      }

      // Marina pier with finger docks & moored boats
      if (idx === 5) {
        const pierX = shoreX + 24;
        coastalFacilities.push({
          id: `marina-${zone}-${idx}`,
          zone,
          kind: 'marina_pier',
          x: pierX,
          y: Math.max(1.6, sampleFootprintGradeY(pierX, z, 28, 4.5, 0, scenario, 0.12)),
          z,
          widthM: 56,
          depthM: 8.5,
          heightM: 0.75,
          yawRad: 0,
          colorHex: '#8C6239',
        });
      }

      for (const uOffZ of [-24, 0, 24]) {
        const uz = z + uOffZ;
        const uShore = findMainlandBeachX(uz, scenario, 1.8);
        if (uShore === null) continue;
        const ux = uShore - 6 - ((idx + Math.abs(uOffZ)) % 7);
        const uYaw = (idx * 0.7 + uOffZ) % (Math.PI * 2);
        coastalFacilities.push({
          id: `umbrella-${zone}-${idx}-${uOffZ}`,
          zone,
          kind: 'umbrella_set',
          x: ux,
          y: sampleFootprintGradeY(ux, uz, 2.4, 2.4, uYaw, scenario, 0.08),
          z: uz,
          widthM: 4.2,
          depthM: 4.2,
          heightM: 2.9,
          yawRad: uYaw,
          colorHex: UMBRELLA_PALETTE[(idx + Math.abs(uOffZ)) % UMBRELLA_PALETTE.length],
        });
      }

      idx++;
    }
  };

  populateMainlandBeach('north_beach', -1540, -610, 82);
  populateMainlandBeach('south_beach', 610, 1540, 82);

  const islands = getCoastalIslands(scenario.id);
  islands.forEach((isl, islIdx) => {
    const zone = islIdx === 0 ? 'island_main' : 'island_north';
    const highShelterId = `shelter-${zone}`;
    evacuationShelters.push({
      id: highShelterId,
      zone,
      label: islIdx === 0 ? 'Markaziy Orol Tepaligi' : 'Shimoliy Orol Tepaligi',
      x: isl.x,
      y: sampleCircleGradeY(isl.x, isl.z, 22, scenario, 0.08),
      z: isl.z,
      radiusM: 22,
    });
    const sampleAngles = [-Math.PI * 0.88, -Math.PI * 0.68, Math.PI * 0.72, Math.PI * 0.52];
    const islandNodes: string[] = [];
    sampleAngles.forEach((ang, aIdx) => {
      for (let r = 0.72; r <= 1.15; r += 0.04) {
        const px = isl.x + Math.cos(ang) * isl.rx * r;
        const pz = isl.z + Math.sin(ang) * isl.rz * r;
        const m = sampleMacroTerrainMeshY(px, pz, scenario);
        const w = sampleHydrologyWaterAt(px, pz, scenario);
        if (w.kind === null && m.y >= 1.5 && m.y <= 9.5) {
          const deckW = aIdx === 1 ? 26 : 12;
          const deckD = aIdx === 1 ? 5.5 : 10;
          const deckY = sampleFootprintGradeY(px, pz, deckW * 0.5 + 0.8, deckD * 0.5 + 0.8, ang, scenario, 0.25);
          const nid = `pnode-isl-${isl.id}-${aIdx}`;
          pedestrianNodes.push({
            id: nid,
            zone,
            x: px,
            y: deckY + 0.25,
            z: pz,
            kind: 'boardwalk',
          });
          if (islandNodes.length > 0) {
            const prevId = islandNodes[islandNodes.length - 1];
            const prevNode = pedestrianNodes.find((n) => n.id === prevId);
            if (prevNode) {
              pedestrianSegments.push({
                id: `pseg-isl-${isl.id}-${aIdx}`,
                aId: prevId,
                bId: nid,
                lengthM: Math.hypot(px - prevNode.x, pz - prevNode.z),
                kind: 'boardwalk',
              });
            }
          }
          islandNodes.push(nid);

          coastalFacilities.push({
            id: `island-deck-${isl.id}-${aIdx}`,
            zone,
            kind: aIdx === 0 ? 'beach_cafe' : aIdx === 1 ? 'tourist_pier' : 'island_deck',
            x: px,
            y: deckY,
            z: pz,
            widthM: deckW,
            depthM: deckD,
            heightM: aIdx === 0 ? 4.8 : 0.8,
            yawRad: ang,
            colorHex: aIdx === 0 ? '#F4EFE6' : '#9C734B',
          });
          const ux = px - Math.cos(ang) * 7;
          const uz = pz - Math.sin(ang) * 7;
          coastalFacilities.push({
            id: `island-umbrella-${isl.id}-${aIdx}`,
            zone,
            kind: 'umbrella_set',
            x: ux,
            y: sampleFootprintGradeY(ux, uz, 2.4, 2.4, ang, scenario, 0.12),
            z: uz,
            widthM: 4.2,
            depthM: 4.2,
            heightM: 2.9,
            yawRad: ang,
            colorHex: UMBRELLA_PALETTE[(islIdx + aIdx) % UMBRELLA_PALETTE.length],
          });
          break;
        }
      }
    });
  });

  // Street lamps along all roads (aligned strictly outside sidewalks/curbs, facing inward toward road centerline)
  const streetLamps: StreetLampSpec[] = [];
  for (const road of roads) {
    const isCoast = road.kind === 'coastal_boulevard';
    const interval = isCoast ? 65 : 58;
    let nextDist = 24;
    for (let i = 1; i < road.points.length; i++) {
      if (road.cumulativeLengths[i] >= nextDist) {
        const p = road.points[i];
        const prev = road.points[i - 1];
        const ang = Math.atan2(p.z - prev.z, p.x - prev.x);
        const side = Math.floor(nextDist / interval) % 2 === 0 ? 1 : -1;
        const off = road.widthM * 0.5 + 1.5;
        const lx = p.x - Math.sin(ang) * off * side;
        const lz = p.z + Math.cos(ang) * off * side;
        // Vector from lamp pole inward toward road centerline (p.x, p.z)
        const toRoadX = p.x - lx;
        const toRoadZ = p.z - lz;
        // Three.js Euler(0, yaw, 0) maps local +X -> (cos(yaw), 0, -sin(yaw))
        const inwardYawRad = Math.atan2(-toRoadZ, toRoadX);
        streetLamps.push({
          x: lx,
          y: road.isBridge
            ? p.y + 0.16
            : Math.max(p.y + 0.06, sampleDryGround(lx, lz, scenario) + SOIL_BELOW_ASPHALT_M + 0.06),
          z: lz,
          roadX: p.x,
          roadZ: p.z,
          yawRad: inwardYawRad,
          kind: isCoast ? 'coast' : 'town',
        });
        nextDist += interval;
      }
    }
  }

  // Raised stone-and-gravel pedestrian walkway strictly along the northern riverside wetland
  const wetlandPts: WetlandWalkwayPoint[] = [];
  for (let wx = -220; wx <= 250; wx += 10) {
    const cz = macroRiverCenterZ(wx, scenario.id);
    const hw = macroRiverHalfWidth(wx, scenario);
    const bankSetback =
      10.8 + 3.0 * Math.sin(wx * 0.028 + 0.6) + 1.4 * Math.cos(wx * 0.062);
    const wz = cz - (hw + bankSetback);
    const soilY = sampleMacroTerrainMeshY(wx, wz, scenario).y;
    const raisedY = Math.max(1.85, soilY + 0.58);
    wetlandPts.push({ x: wx, y: raisedY, z: wz });
  }
  // Smooth elevation profile across neighbors to avoid abrupt vertical kinks
  const smoothedWetlandPts: WetlandWalkwayPoint[] = wetlandPts.map((pt, idx) => {
    const prev = wetlandPts[Math.max(0, idx - 1)];
    const next = wetlandPts[Math.min(wetlandPts.length - 1, idx + 1)];
    const smoothY = Math.max(pt.y, (prev.y + pt.y * 2 + next.y) * 0.25);
    return { x: pt.x, y: smoothY, z: pt.z };
  });
  const wetlandOverlooks: WetlandOverlookSpec[] = [-45, 78].map((ox, oIdx) => {
    const nearest =
      smoothedWetlandPts.reduce((best, p) =>
        Math.abs(p.x - ox) < Math.abs(best.x - ox) ? p : best
      ) ?? smoothedWetlandPts[0];
    return {
      id: `wetland-overlook-north-${oIdx}`,
      x: nearest.x,
      y: nearest.y,
      z: nearest.z + 2.5,
      yawRad: 0,
      radiusM: 3.1,
    };
  });
  const wetlandWalkway: WetlandWalkwaySpec = {
    id: 'walkway-north-wetland',
    district: 'north_wetland',
    widthM: 3.4,
    points: smoothedWetlandPts,
    overlooks: wetlandOverlooks,
  };

  // Foothill Steel-Lattice Communication Tower overlooking North Town & Valley
  const commTowerX = -545;
  const commTowerZ = czMid - 640;
  const commTowerPadR = 11.0;
  const commTower: CommTowerSpec = {
    id: 'comm-tower-foothill',
    x: commTowerX,
    y: sampleCircleGradeY(commTowerX, commTowerZ, commTowerPadR, scenario, 0.2),
    z: commTowerZ,
    heightM: 62,
    padRadiusM: commTowerPadR,
  };

  // Tall Red-and-White Striped Lighthouse on Northern Coastal Rocky Island (Shimoliy Qoyali Orol)
  const northIsland = islands[1] ?? islands[0];
  const lhX = northIsland.x + northIsland.rx * 0.15;
  const lhZ = northIsland.z - northIsland.rz * 0.10;
  const lhBaseR = 4.2;
  const lighthouse: LighthouseSpec = {
    id: 'lighthouse-north-island',
    islandId: northIsland.id,
    x: lhX,
    y: sampleCircleGradeY(lhX, lhZ, lhBaseR + 5.0, scenario, 0.25),
    z: lhZ,
    heightM: 43,
    baseRadiusM: lhBaseR,
  };

  const northCoastAnchor = northBeachAnchors[Math.floor(northBeachAnchors.length * 0.5)] ?? {
    x: 640,
    z: -980,
  };
  const southCoastAnchor = southBeachAnchors[Math.floor(southBeachAnchors.length * 0.5)] ?? {
    x: 740,
    z: 980,
  };

  const plan: WorldInfrastructurePlan = {
    scenarioId: scenario.id,
    roads,
    trafficLoops,
    intersections,
    crosswalks,
    busStops,
    evacuationShelters,
    streetFurniture,
    roadSigns,
    courtyardPaths,
    urbanTrees,
    pedestrianNodes,
    pedestrianSegments,
    buildings,
    blockTerraces: [...terracePlan.north, ...terracePlan.south],
    parks,
    coastalFacilities,
    streetLamps,
    wetlandWalkway,
    commTower,
    lighthouse,
    bridgeSpec,
    northFlatY: terracePlan.northFlatY,
    southFlatY: terracePlan.southFlatY,
    townBounds: {
      north: {
        minX: colXs[0] - 24,
        maxX: colXs[colXs.length - 1] + 24,
        minZ: northRowZs[northRowZs.length - 1] - 24,
        maxZ: northRowZs[0] + 24,
      },
      south: {
        minX: colXs[0] - 24,
        maxX: colXs[colXs.length - 1] + 24,
        minZ: southRowZs[0] - 24,
        maxZ: southRowZs[southRowZs.length - 1] + 24,
      },
    },
    coastAnchors: {
      northBeach: { x: northCoastAnchor.x + 25, z: northCoastAnchor.z },
      southBeach: { x: southCoastAnchor.x + 25, z: southCoastAnchor.z },
      foothillNorthCenter: { x: colXs[3], z: northRowZs[2] },
      foothillSouthCenter: { x: colXs[3], z: southRowZs[2] },
      bridgeCenter: { x: bridgeX, z: czMid },
    },
  };

  INFRA_CACHE.set(scenario.id, plan);
  return plan;
}

export function isInsideUrbanOrCoastalInfrastructure(
  x: number,
  z: number,
  scenario: ScenarioDefinition
): boolean {
  const plan = generateWorldInfrastructure(scenario);
  const terracePlan = getTownTerracePlan(scenario);

  if (sampleSteppedTownGrade(x, z, terracePlan) !== null) {
    return true;
  }

  // Clear hill ridge compound around hilltop communication tower
  if (Math.hypot(x - plan.commTower.x, z - plan.commTower.z) < plan.commTower.padRadiusM + 10) {
    return true;
  }

  // Clear northern rocky island compound around tall lighthouse & keeper cottage
  if (Math.hypot(x - plan.lighthouse.x, z - plan.lighthouse.z) < plan.lighthouse.baseRadiusM + 12) {
    return true;
  }

  if (x >= 260 && x <= 1950 && Math.abs(z) <= 1800) {
    for (let i = 0; i < plan.coastalFacilities.length; i++) {
      const f = plan.coastalFacilities[i];
      const pad = Math.max(f.widthM, f.depthM) * 0.55 + 6;
      if (Math.abs(x - f.x) < pad && Math.abs(z - f.z) < pad) {
        return true;
      }
    }
  }

  for (let r = 0; r < plan.roads.length; r++) {
    const road = plan.roads[r];
    if (road.kind === 'town_avenue' || road.kind === 'town_street') continue;
    const clearHalfW = road.widthM * 0.5 + 6.5;
    for (let i = 0; i < road.points.length; i += 2) {
      const pt = road.points[i];
      if (Math.abs(x - pt.x) < clearHalfW && Math.abs(z - pt.z) < clearHalfW) {
        return true;
      }
    }
  }

  // Expanded reed & marsh-grass clearance buffer along the northern wetland walkway and its 2 viewing overlooks
  const wPts = plan.wetlandWalkway.points;
  if (x >= -240 && x <= 270 && wPts.length > 1) {
    const clearDistSq = 6.2 * 6.2;
    for (let i = 0; i < wPts.length - 1; i++) {
      const a = wPts[i];
      const b = wPts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const qx = a.x + dx * t;
      const qz = a.z + dz * t;
      if ((x - qx) * (x - qx) + (z - qz) * (z - qz) < clearDistSq) {
        return true;
      }
    }
    for (let o = 0; o < plan.wetlandWalkway.overlooks.length; o++) {
      const ov = plan.wetlandWalkway.overlooks[o];
      const rClear = ov.radiusM + 3.4;
      if ((x - ov.x) * (x - ov.x) + (z - ov.z) * (z - ov.z) < rClear * rClear) {
        return true;
      }
    }
  }

  return false;
}

export interface RoadHitInfo {
  roadId: string;
  kind: RoadKind;
  isBridge: boolean;
  district: 'valley_bridge' | 'north_town' | 'south_town' | 'north_beach' | 'south_beach';
  x: number;
  y: number;
  z: number;
  yawRad: number;
  widthM: number;
  distM: number;
  affectedLoopIds: string[];
}

export function computeCoastalSurgeM(
  floodWaterRiseM: number,
  landslideActive: boolean,
  hydrologicalMode: string,
  weatherPreset: string = 'clear'
): number {
  let surge = Math.max(0, floodWaterRiseM) * 0.42;
  if (hydrologicalMode === 'tsunami') surge += 1.65;
  else if (hydrologicalMode === 'monsoon') surge += 0.95;
  else if (hydrologicalMode === 'landslide' || landslideActive) surge += 0.55;
  if (weatherPreset === 'storm') surge += 0.65;
  return Math.min(2.9, Math.max(0, surge));
}

export function findNearestRoadAt(
  x: number,
  z: number,
  scenario: ScenarioDefinition,
  maxDistM = 28
): RoadHitInfo | null {
  const plan = generateWorldInfrastructure(scenario);

  let bestScore = Infinity;
  let bestHit: RoadHitInfo | null = null;

  for (let r = 0; r < plan.roads.length; r++) {
    const road = plan.roads[r];
    if (road.points.length < 2) continue;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const cx = a.x + dx * t;
      const cy = a.y + (b.y - a.y) * t;
      const cz = a.z + dz * t;
      const distM = Math.hypot(x - cx, z - cz);

      if (distM > maxDistM + road.widthM * 0.5) continue;
      const edgeDist = Math.max(0, distM - road.widthM * 0.5);
      const score = (road.isBridge ? edgeDist - 2.0 : edgeDist) + distM * 0.01;

      if (score < bestScore) {
        bestScore = score;
        const district: RoadHitInfo['district'] = road.isBridge
          ? 'valley_bridge'
          : road.id.includes('north-coastal')
            ? 'north_beach'
            : road.id.includes('south-coastal')
              ? 'south_beach'
              : road.id.includes('north')
                ? 'north_town'
                : 'south_town';

        const affectedLoopIds: string[] = [];
        for (const lp of plan.trafficLoops) {
          for (let k = 0; k < lp.waypoints.length; k += 2) {
            const wp = lp.waypoints[k];
            if (Math.hypot(wp.x - cx, wp.z - cz) <= 35) {
              affectedLoopIds.push(lp.id);
              break;
            }
          }
        }

        bestHit = {
          roadId: road.id,
          kind: road.kind,
          isBridge: Boolean(road.isBridge),
          district,
          x: cx,
          y: cy,
          z: cz,
          yawRad: Math.atan2(dz, dx),
          widthM: road.widthM,
          distM,
          affectedLoopIds,
        };
      }
    }
  }

  return bestHit;
}

