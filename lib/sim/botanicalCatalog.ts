// 80-Species Botanical Taxonomy & Climate/Altitude/Pressure Zoning Catalog
// Covers Tropical Coastal Lowlands (0m) through Cold Subalpine & High Alpine Tundra (4200m)

export type BotanicalMorphology3D =
  | 'spreading_broadleaf'
  | 'slender_riparian'
  | 'palm_frond'
  | 'tropical_broadleaf'
  | 'bamboo_culm'
  | 'spruce_spire'
  | 'alpine_pine'
  | 'flowering_shrub'
  | 'alpine_krummholz'
  | 'wetland_tussock';

export const MORPHOLOGY_3D_CODES: Record<BotanicalMorphology3D, number> = {
  spreading_broadleaf: 0,
  slender_riparian: 1,
  palm_frond: 2,
  tropical_broadleaf: 3,
  bamboo_culm: 4,
  spruce_spire: 5,
  alpine_pine: 6,
  flowering_shrub: 7,
  alpine_krummholz: 8,
  wetland_tussock: 9,
};

export interface BotanicalSpecies {
  id: number;
  name: string;
  scientificName: string;
  climateZone: 'tropical' | 'subtropical' | 'temperate' | 'boreal' | 'subalpine' | 'alpine' | 'riparian' | 'coastal';
  minElevationM: number;
  maxElevationM: number;
  maxSlope: number;
  preferredMoisture: number; // 0 (arid) to 1 (aquatic/wet)
  canopyStyle: 'fluffy_broadleaf' | 'needle_conifer' | 'palm_frond' | 'bamboo_culm' | 'shrub_cluster' | 'dwarf_krummholz';
  morphology3D: BotanicalMorphology3D;
  baseScale: number;
  tintR: number;
  tintG: number;
  tintB: number;
}

export const BOTANICAL_SPECIES_CATALOG: BotanicalSpecies[] = [
  // --- 1-15: Tropical & Subtropical Lowland Flora (0m - 900m) ---
  { id: 0, name: 'Coconut Palm', scientificName: 'Cocos nucifera', climateZone: 'tropical', minElevationM: 0, maxElevationM: 95, maxSlope: 0.35, preferredMoisture: 0.8, canopyStyle: 'palm_frond', morphology3D: 'palm_frond', baseScale: 1.85, tintR: 0.52, tintG: 0.84, tintB: 0.34 },
  { id: 1, name: 'Mangrove Red', scientificName: 'Rhizophora mangle', climateZone: 'coastal', minElevationM: 0, maxElevationM: 18, maxSlope: 0.25, preferredMoisture: 1.0, canopyStyle: 'fluffy_broadleaf', morphology3D: 'tropical_broadleaf', baseScale: 1.25, tintR: 0.38, tintG: 0.68, tintB: 0.36 },
  { id: 2, name: 'Royal Poinciana', scientificName: 'Delonix regia', climateZone: 'tropical', minElevationM: 4, maxElevationM: 240, maxSlope: 0.42, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'tropical_broadleaf', baseScale: 1.65, tintR: 0.78, tintG: 0.42, tintB: 0.26 },
  { id: 3, name: 'Banana Tree', scientificName: 'Musa acuminata', climateZone: 'tropical', minElevationM: 0, maxElevationM: 350, maxSlope: 0.45, preferredMoisture: 0.85, canopyStyle: 'fluffy_broadleaf', morphology3D: 'tropical_broadleaf', baseScale: 1.15, tintR: 0.60, tintG: 0.90, tintB: 0.28 },
  { id: 4, name: 'Papaya Tree', scientificName: 'Carica papaya', climateZone: 'tropical', minElevationM: 2, maxElevationM: 300, maxSlope: 0.38, preferredMoisture: 0.72, canopyStyle: 'fluffy_broadleaf', morphology3D: 'palm_frond', baseScale: 1.05, tintR: 0.56, tintG: 0.84, tintB: 0.32 },
  { id: 5, name: 'Teak Tree', scientificName: 'Tectona grandis', climateZone: 'tropical', minElevationM: 12, maxElevationM: 450, maxSlope: 0.52, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.75, tintR: 0.48, tintG: 0.74, tintB: 0.38 },
  { id: 6, name: 'Mahogany', scientificName: 'Swietenia mahagoni', climateZone: 'tropical', minElevationM: 8, maxElevationM: 420, maxSlope: 0.48, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.95, tintR: 0.42, tintG: 0.68, tintB: 0.40 },
  { id: 7, name: 'Bamboo Giant', scientificName: 'Dendrocalamus giganteus', climateZone: 'tropical', minElevationM: 0, maxElevationM: 600, maxSlope: 0.55, preferredMoisture: 0.9, canopyStyle: 'bamboo_culm', morphology3D: 'bamboo_culm', baseScale: 2.2, tintR: 0.46, tintG: 0.78, tintB: 0.32 },
  { id: 8, name: 'Bamboo Golden', scientificName: 'Phyllostachys aurea', climateZone: 'subtropical', minElevationM: 15, maxElevationM: 800, maxSlope: 0.6, preferredMoisture: 0.75, canopyStyle: 'bamboo_culm', morphology3D: 'bamboo_culm', baseScale: 1.65, tintR: 0.74, tintG: 0.84, tintB: 0.36 },
  { id: 9, name: 'Bamboo Black', scientificName: 'Phyllostachys nigra', climateZone: 'subtropical', minElevationM: 25, maxElevationM: 900, maxSlope: 0.6, preferredMoisture: 0.8, canopyStyle: 'bamboo_culm', morphology3D: 'bamboo_culm', baseScale: 1.5, tintR: 0.34, tintG: 0.54, tintB: 0.28 },
  { id: 10, name: 'Eucalyptus Blue', scientificName: 'Eucalyptus globulus', climateZone: 'subtropical', minElevationM: 40, maxElevationM: 1200, maxSlope: 0.65, preferredMoisture: 0.5, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 2.05, tintR: 0.50, tintG: 0.68, tintB: 0.56 },
  { id: 11, name: 'Camellia Sinensis', scientificName: 'Camellia sinensis', climateZone: 'subtropical', minElevationM: 80, maxElevationM: 1400, maxSlope: 0.7, preferredMoisture: 0.7, canopyStyle: 'shrub_cluster', morphology3D: 'flowering_shrub', baseScale: 0.85, tintR: 0.38, tintG: 0.72, tintB: 0.34 },
  { id: 12, name: 'Citrus Lemon', scientificName: 'Citrus limon', climateZone: 'subtropical', minElevationM: 10, maxElevationM: 700, maxSlope: 0.42, preferredMoisture: 0.6, canopyStyle: 'fluffy_broadleaf', morphology3D: 'tropical_broadleaf', baseScale: 1.1, tintR: 0.52, tintG: 0.78, tintB: 0.34 },
  { id: 13, name: 'Olive Tree', scientificName: 'Olea europaea', climateZone: 'subtropical', minElevationM: 15, maxElevationM: 800, maxSlope: 0.65, preferredMoisture: 0.3, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.25, tintR: 0.56, tintG: 0.64, tintB: 0.46 },
  { id: 14, name: 'Date Palm', scientificName: 'Phoenix dactylifera', climateZone: 'subtropical', minElevationM: 0, maxElevationM: 400, maxSlope: 0.35, preferredMoisture: 0.4, canopyStyle: 'palm_frond', morphology3D: 'palm_frond', baseScale: 1.75, tintR: 0.48, tintG: 0.74, tintB: 0.38 },

  // --- 16-40: Temperate Broadleaf & Mixed Forest Belt (0m - 1800m) ---
  { id: 15, name: 'English Oak', scientificName: 'Quercus robur', climateZone: 'temperate', minElevationM: 2, maxElevationM: 950, maxSlope: 0.55, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.75, tintR: 0.46, tintG: 0.70, tintB: 0.34 },
  { id: 16, name: 'Red Oak', scientificName: 'Quercus rubra', climateZone: 'temperate', minElevationM: 10, maxElevationM: 1050, maxSlope: 0.55, preferredMoisture: 0.6, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.8, tintR: 0.74, tintG: 0.40, tintB: 0.26 },
  { id: 17, name: 'Sugar Maple', scientificName: 'Acer saccharum', climateZone: 'temperate', minElevationM: 20, maxElevationM: 1150, maxSlope: 0.6, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.65, tintR: 0.86, tintG: 0.54, tintB: 0.20 },
  { id: 18, name: 'Japanese Maple', scientificName: 'Acer palmatum', climateZone: 'temperate', minElevationM: 5, maxElevationM: 850, maxSlope: 0.5, preferredMoisture: 0.68, canopyStyle: 'fluffy_broadleaf', morphology3D: 'flowering_shrub', baseScale: 1.05, tintR: 0.82, tintG: 0.32, tintB: 0.24 },
  { id: 19, name: 'American Beech', scientificName: 'Fagus grandifolia', climateZone: 'temperate', minElevationM: 60, maxElevationM: 1200, maxSlope: 0.55, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.7, tintR: 0.48, tintG: 0.72, tintB: 0.36 },
  { id: 20, name: 'European Beech', scientificName: 'Fagus sylvatica', climateZone: 'temperate', minElevationM: 80, maxElevationM: 1350, maxSlope: 0.6, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.8, tintR: 0.46, tintG: 0.74, tintB: 0.36 },
  { id: 21, name: 'White Ash', scientificName: 'Fraxinus americana', climateZone: 'temperate', minElevationM: 15, maxElevationM: 950, maxSlope: 0.48, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.65, tintR: 0.52, tintG: 0.76, tintB: 0.38 },
  { id: 22, name: 'Black Walnut', scientificName: 'Juglans nigra', climateZone: 'temperate', minElevationM: 10, maxElevationM: 850, maxSlope: 0.45, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.85, tintR: 0.42, tintG: 0.66, tintB: 0.34 },
  { id: 23, name: 'Paper Birch', scientificName: 'Betula papyrifera', climateZone: 'temperate', minElevationM: 30, maxElevationM: 1450, maxSlope: 0.55, preferredMoisture: 0.75, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.45, tintR: 0.62, tintG: 0.80, tintB: 0.42 },
  { id: 24, name: 'Silver Birch', scientificName: 'Betula pendula', climateZone: 'temperate', minElevationM: 20, maxElevationM: 1400, maxSlope: 0.55, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.38, tintR: 0.58, tintG: 0.78, tintB: 0.40 },
  { id: 25, name: 'Black Alder', scientificName: 'Alnus glutinosa', climateZone: 'riparian', minElevationM: 0, maxElevationM: 650, maxSlope: 0.4, preferredMoisture: 0.95, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.5, tintR: 0.40, tintG: 0.68, tintB: 0.34 },
  { id: 26, name: 'White Willow', scientificName: 'Salix alba', climateZone: 'riparian', minElevationM: 0, maxElevationM: 600, maxSlope: 0.35, preferredMoisture: 1.0, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.65, tintR: 0.50, tintG: 0.72, tintB: 0.46 },
  { id: 27, name: 'Weeping Willow', scientificName: 'Salix babylonica', climateZone: 'riparian', minElevationM: 0, maxElevationM: 520, maxSlope: 0.3, preferredMoisture: 1.0, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.85, tintR: 0.46, tintG: 0.74, tintB: 0.42 },
  { id: 28, name: 'Trembling Aspen', scientificName: 'Populus tremuloides', climateZone: 'temperate', minElevationM: 180, maxElevationM: 1950, maxSlope: 0.6, preferredMoisture: 0.65, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.35, tintR: 0.66, tintG: 0.80, tintB: 0.36 },
  { id: 29, name: 'Lombardy Poplar', scientificName: 'Populus nigra', climateZone: 'temperate', minElevationM: 5, maxElevationM: 800, maxSlope: 0.4, preferredMoisture: 0.8, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 2.0, tintR: 0.44, tintG: 0.68, tintB: 0.36 },
  { id: 30, name: 'American Elm', scientificName: 'Ulmus americana', climateZone: 'temperate', minElevationM: 10, maxElevationM: 850, maxSlope: 0.45, preferredMoisture: 0.75, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.75, tintR: 0.48, tintG: 0.70, tintB: 0.36 },
  { id: 31, name: 'Basswood', scientificName: 'Tilia americana', climateZone: 'temperate', minElevationM: 30, maxElevationM: 950, maxSlope: 0.5, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.65, tintR: 0.50, tintG: 0.74, tintB: 0.35 },
  { id: 32, name: 'Sycamore', scientificName: 'Platanus occidentalis', climateZone: 'riparian', minElevationM: 0, maxElevationM: 700, maxSlope: 0.4, preferredMoisture: 0.9, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.95, tintR: 0.54, tintG: 0.76, tintB: 0.40 },
  { id: 33, name: 'Sweetgum', scientificName: 'Liquidambar styraciflua', climateZone: 'temperate', minElevationM: 10, maxElevationM: 750, maxSlope: 0.45, preferredMoisture: 0.7, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.6, tintR: 0.78, tintG: 0.38, tintB: 0.26 },
  { id: 34, name: 'Box Elder', scientificName: 'Acer negundo', climateZone: 'temperate', minElevationM: 15, maxElevationM: 1050, maxSlope: 0.52, preferredMoisture: 0.75, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.4, tintR: 0.46, tintG: 0.68, tintB: 0.34 },
  { id: 35, name: 'Hornbeam', scientificName: 'Carpinus betulus', climateZone: 'temperate', minElevationM: 35, maxElevationM: 950, maxSlope: 0.55, preferredMoisture: 0.6, canopyStyle: 'fluffy_broadleaf', morphology3D: 'spreading_broadleaf', baseScale: 1.32, tintR: 0.44, tintG: 0.66, tintB: 0.34 },
  { id: 36, name: 'Hazelnut', scientificName: 'Corylus avellana', climateZone: 'temperate', minElevationM: 10, maxElevationM: 1200, maxSlope: 0.65, preferredMoisture: 0.6, canopyStyle: 'shrub_cluster', morphology3D: 'flowering_shrub', baseScale: 0.9, tintR: 0.48, tintG: 0.70, tintB: 0.36 },
  { id: 37, name: 'Hawthorn', scientificName: 'Crataegus monogyna', climateZone: 'temperate', minElevationM: 5, maxElevationM: 1100, maxSlope: 0.65, preferredMoisture: 0.5, canopyStyle: 'shrub_cluster', morphology3D: 'flowering_shrub', baseScale: 0.85, tintR: 0.54, tintG: 0.66, tintB: 0.38 },
  { id: 38, name: 'Blackthorn', scientificName: 'Prunus spinosa', climateZone: 'temperate', minElevationM: 0, maxElevationM: 900, maxSlope: 0.65, preferredMoisture: 0.5, canopyStyle: 'shrub_cluster', morphology3D: 'flowering_shrub', baseScale: 0.8, tintR: 0.42, tintG: 0.60, tintB: 0.38 },
  { id: 39, name: 'Rowan Tree', scientificName: 'Sorbus aucuparia', climateZone: 'temperate', minElevationM: 120, maxElevationM: 1750, maxSlope: 0.68, preferredMoisture: 0.6, canopyStyle: 'fluffy_broadleaf', morphology3D: 'slender_riparian', baseScale: 1.25, tintR: 0.54, tintG: 0.70, tintB: 0.34 },

  // --- 41-65: Boreal & Subalpine Coniferous Forest Belt (250m - 3600m) ---
  { id: 40, name: 'Scots Pine', scientificName: 'Pinus sylvestris', climateZone: 'boreal', minElevationM: 250, maxElevationM: 1950, maxSlope: 0.72, preferredMoisture: 0.5, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.75, tintR: 0.34, tintG: 0.58, tintB: 0.38 },
  { id: 41, name: 'Norway Spruce', scientificName: 'Picea abies', climateZone: 'boreal', minElevationM: 320, maxElevationM: 2150, maxSlope: 0.72, preferredMoisture: 0.65, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.95, tintR: 0.24, tintG: 0.48, tintB: 0.32 },
  { id: 42, name: 'White Spruce', scientificName: 'Picea glauca', climateZone: 'boreal', minElevationM: 380, maxElevationM: 2250, maxSlope: 0.7, preferredMoisture: 0.6, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.8, tintR: 0.28, tintG: 0.54, tintB: 0.42 },
  { id: 43, name: 'Black Spruce', scientificName: 'Picea mariana', climateZone: 'boreal', minElevationM: 300, maxElevationM: 2050, maxSlope: 0.65, preferredMoisture: 0.8, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.45, tintR: 0.22, tintG: 0.44, tintB: 0.34 },
  { id: 44, name: 'Balsam Fir', scientificName: 'Abies balsamea', climateZone: 'boreal', minElevationM: 350, maxElevationM: 2300, maxSlope: 0.7, preferredMoisture: 0.7, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.65, tintR: 0.28, tintG: 0.52, tintB: 0.36 },
  { id: 45, name: 'Grand Fir', scientificName: 'Abies grandis', climateZone: 'subalpine', minElevationM: 500, maxElevationM: 2450, maxSlope: 0.72, preferredMoisture: 0.7, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 2.15, tintR: 0.26, tintG: 0.54, tintB: 0.34 },
  { id: 46, name: 'Douglas Fir', scientificName: 'Pseudotsuga menziesii', climateZone: 'subalpine', minElevationM: 350, maxElevationM: 2550, maxSlope: 0.76, preferredMoisture: 0.6, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 2.25, tintR: 0.32, tintG: 0.56, tintB: 0.36 },
  { id: 47, name: 'Ponderosa Pine', scientificName: 'Pinus ponderosa', climateZone: 'subalpine', minElevationM: 450, maxElevationM: 2600, maxSlope: 0.74, preferredMoisture: 0.4, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 2.05, tintR: 0.38, tintG: 0.60, tintB: 0.38 },
  { id: 48, name: 'Lodgepole Pine', scientificName: 'Pinus contorta', climateZone: 'subalpine', minElevationM: 600, maxElevationM: 2800, maxSlope: 0.78, preferredMoisture: 0.5, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.55, tintR: 0.30, tintG: 0.54, tintB: 0.35 },
  { id: 49, name: 'Eastern White Pine', scientificName: 'Pinus strobus', climateZone: 'temperate', minElevationM: 120, maxElevationM: 1500, maxSlope: 0.6, preferredMoisture: 0.6, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 2.15, tintR: 0.36, tintG: 0.58, tintB: 0.42 },
  { id: 50, name: 'Western Hemlock', scientificName: 'Tsuga heterophylla', climateZone: 'subalpine', minElevationM: 300, maxElevationM: 2200, maxSlope: 0.72, preferredMoisture: 0.8, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.95, tintR: 0.26, tintG: 0.48, tintB: 0.32 },
  { id: 51, name: 'European Larch', scientificName: 'Larix decidua', climateZone: 'subalpine', minElevationM: 750, maxElevationM: 2700, maxSlope: 0.78, preferredMoisture: 0.6, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.75, tintR: 0.52, tintG: 0.56, tintB: 0.22 },
  { id: 52, name: 'Tamarack Larch', scientificName: 'Larix laricina', climateZone: 'boreal', minElevationM: 350, maxElevationM: 1950, maxSlope: 0.65, preferredMoisture: 0.85, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.5, tintR: 0.48, tintG: 0.54, tintB: 0.20 },
  { id: 53, name: 'Alpine Larch', scientificName: 'Larix lyallii', climateZone: 'alpine', minElevationM: 1450, maxElevationM: 3150, maxSlope: 0.82, preferredMoisture: 0.6, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.35, tintR: 0.54, tintG: 0.58, tintB: 0.22 },
  { id: 54, name: 'Subalpine Fir', scientificName: 'Abies lasiocarpa', climateZone: 'subalpine', minElevationM: 1200, maxElevationM: 3050, maxSlope: 0.82, preferredMoisture: 0.65, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.65, tintR: 0.28, tintG: 0.50, tintB: 0.38 },
  { id: 55, name: 'Engelmann Spruce', scientificName: 'Picea engelmannii', climateZone: 'subalpine', minElevationM: 1300, maxElevationM: 3200, maxSlope: 0.82, preferredMoisture: 0.7, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.75, tintR: 0.30, tintG: 0.52, tintB: 0.40 },
  { id: 56, name: 'Bristlecone Pine', scientificName: 'Pinus longaeva', climateZone: 'alpine', minElevationM: 1950, maxElevationM: 3850, maxSlope: 0.85, preferredMoisture: 0.2, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.15, tintR: 0.42, tintG: 0.56, tintB: 0.38 },
  { id: 57, name: 'Whitebark Pine', scientificName: 'Pinus albicaulis', climateZone: 'alpine', minElevationM: 1650, maxElevationM: 3500, maxSlope: 0.84, preferredMoisture: 0.4, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.28, tintR: 0.36, tintG: 0.52, tintB: 0.42 },
  { id: 58, name: 'Limber Pine', scientificName: 'Pinus flexilis', climateZone: 'subalpine', minElevationM: 1100, maxElevationM: 3100, maxSlope: 0.78, preferredMoisture: 0.45, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.5, tintR: 0.34, tintG: 0.50, tintB: 0.40 },
  { id: 59, name: 'Western Red Cedar', scientificName: 'Thuja plicata', climateZone: 'subalpine', minElevationM: 220, maxElevationM: 1950, maxSlope: 0.68, preferredMoisture: 0.85, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 2.2, tintR: 0.24, tintG: 0.46, tintB: 0.28 },

  // --- 60-80: Alpine Tundra, Krummholz, Shrubs & Wetland Flora (0m - 4250m) ---
  { id: 60, name: 'Mountain Hemlock', scientificName: 'Tsuga mertensiana', climateZone: 'subalpine', minElevationM: 950, maxElevationM: 2550, maxSlope: 0.76, preferredMoisture: 0.75, canopyStyle: 'needle_conifer', morphology3D: 'spruce_spire', baseScale: 1.55, tintR: 0.26, tintG: 0.48, tintB: 0.34 },
  { id: 61, name: 'Sierra Juniper', scientificName: 'Juniperus occidentalis', climateZone: 'subalpine', minElevationM: 1150, maxElevationM: 3300, maxSlope: 0.85, preferredMoisture: 0.3, canopyStyle: 'needle_conifer', morphology3D: 'alpine_pine', baseScale: 1.25, tintR: 0.40, tintG: 0.54, tintB: 0.42 },
  { id: 62, name: 'Common Juniper', scientificName: 'Juniperus communis', climateZone: 'alpine', minElevationM: 600, maxElevationM: 3200, maxSlope: 0.82, preferredMoisture: 0.4, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.75, tintR: 0.36, tintG: 0.56, tintB: 0.38 },
  { id: 63, name: 'Dwarf Willow', scientificName: 'Salix herbacea', climateZone: 'alpine', minElevationM: 2100, maxElevationM: 4100, maxSlope: 0.85, preferredMoisture: 0.7, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.48, tintR: 0.44, tintG: 0.66, tintB: 0.40 },
  { id: 64, name: 'Alpine Birch', scientificName: 'Betula nana', climateZone: 'alpine', minElevationM: 1700, maxElevationM: 3650, maxSlope: 0.82, preferredMoisture: 0.6, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.65, tintR: 0.52, tintG: 0.68, tintB: 0.38 },
  { id: 65, name: 'Mountain Heather', scientificName: 'Phyllodoce empetriformis', climateZone: 'alpine', minElevationM: 1500, maxElevationM: 3500, maxSlope: 0.78, preferredMoisture: 0.6, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.45, tintR: 0.62, tintG: 0.56, tintB: 0.54 },
  { id: 66, name: 'Rhododendron Lapponicum', scientificName: 'Rhododendron lapponicum', climateZone: 'alpine', minElevationM: 1850, maxElevationM: 3750, maxSlope: 0.82, preferredMoisture: 0.55, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.55, tintR: 0.66, tintG: 0.48, tintB: 0.60 },
  { id: 67, name: 'Crowberry', scientificName: 'Empetrum nigrum', climateZone: 'alpine', minElevationM: 1300, maxElevationM: 3900, maxSlope: 0.82, preferredMoisture: 0.5, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.42, tintR: 0.34, tintG: 0.48, tintB: 0.34 },
  { id: 68, name: 'Bearberry', scientificName: 'Arctostaphylos uva-ursi', climateZone: 'alpine', minElevationM: 850, maxElevationM: 3300, maxSlope: 0.78, preferredMoisture: 0.4, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.48, tintR: 0.48, tintG: 0.60, tintB: 0.36 },
  { id: 69, name: 'Mountain Avens', scientificName: 'Dryas octopetala', climateZone: 'alpine', minElevationM: 1700, maxElevationM: 4050, maxSlope: 0.85, preferredMoisture: 0.45, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.4, tintR: 0.64, tintG: 0.72, tintB: 0.52 },
  { id: 70, name: 'Daryo Hovuzi Qamishi', scientificName: 'Phragmites australis', climateZone: 'riparian', minElevationM: 0, maxElevationM: 1400, maxSlope: 0.45, preferredMoisture: 1.0, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 1.05, tintR: 0.48, tintG: 0.68, tintB: 0.32 },
  { id: 71, name: 'Broadleaf Cattail', scientificName: 'Typha latifolia', climateZone: 'riparian', minElevationM: 0, maxElevationM: 280, maxSlope: 0.25, preferredMoisture: 1.0, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 1.05, tintR: 0.50, tintG: 0.68, tintB: 0.30 },
  { id: 72, name: 'Yellow Iris', scientificName: 'Iris pseudacorus', climateZone: 'riparian', minElevationM: 0, maxElevationM: 320, maxSlope: 0.32, preferredMoisture: 0.95, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 0.7, tintR: 0.62, tintG: 0.78, tintB: 0.28 },
  { id: 73, name: 'Sedge Tussock', scientificName: 'Carex stricta', climateZone: 'riparian', minElevationM: 0, maxElevationM: 900, maxSlope: 0.45, preferredMoisture: 0.9, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 0.6, tintR: 0.52, tintG: 0.74, tintB: 0.35 },
  { id: 74, name: 'Butterbur', scientificName: 'Petasites hybridus', climateZone: 'riparian', minElevationM: 20, maxElevationM: 1200, maxSlope: 0.55, preferredMoisture: 0.85, canopyStyle: 'shrub_cluster', morphology3D: 'flowering_shrub', baseScale: 0.85, tintR: 0.44, tintG: 0.70, tintB: 0.36 },
  { id: 75, name: 'Alpine Meadow Grass', scientificName: 'Poa alpina', climateZone: 'alpine', minElevationM: 1200, maxElevationM: 4200, maxSlope: 0.75, preferredMoisture: 0.6, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 0.52, tintR: 0.58, tintG: 0.80, tintB: 0.36 },
  { id: 76, name: 'Blue Fescue', scientificName: 'Festuca glauca', climateZone: 'temperate', minElevationM: 100, maxElevationM: 2300, maxSlope: 0.68, preferredMoisture: 0.4, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 0.55, tintR: 0.44, tintG: 0.64, tintB: 0.56 },
  { id: 77, name: 'Pampas Grass', scientificName: 'Cortaderia selloana', climateZone: 'subtropical', minElevationM: 0, maxElevationM: 550, maxSlope: 0.45, preferredMoisture: 0.6, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 1.15, tintR: 0.76, tintG: 0.80, tintB: 0.62 },
  { id: 78, name: 'Horsetail Reed', scientificName: 'Equisetum arvense', climateZone: 'riparian', minElevationM: 0, maxElevationM: 1600, maxSlope: 0.52, preferredMoisture: 0.95, canopyStyle: 'dwarf_krummholz', morphology3D: 'wetland_tussock', baseScale: 0.58, tintR: 0.42, tintG: 0.68, tintB: 0.34 },
  { id: 79, name: 'Alpine Moss Campion', scientificName: 'Silene acaulis', climateZone: 'alpine', minElevationM: 2200, maxElevationM: 4300, maxSlope: 0.9, preferredMoisture: 0.35, canopyStyle: 'dwarf_krummholz', morphology3D: 'alpine_krummholz', baseScale: 0.36, tintR: 0.72, tintG: 0.50, tintB: 0.64 },
];
