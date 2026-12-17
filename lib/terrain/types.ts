export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';

export type AnalysisMode =
  | 'realistic'
  | 'heightmap'
  | 'heatmap'
  | 'slope'
  | 'wireframe'
  | 'drainage'
  | 'snow_glacier'
  | 'cross_section';

export type CameraPreset = 'perspective' | 'top' | 'front' | 'side';

export interface TerrainParams {
  widthM: number; // 10,000 m
  depthM: number; // 6,000 m
  maxElevationM: number; // ~4,320 m baseline
  mountainHeightScale: number; // 0.5 .. 1.5
  seaLevelM: number; // -120 .. +350 m (default 0)
  snowCoverage: number; // 0.0 .. 1.0 (default 0.56)
  erosionIntensity: number; // 0.0 .. 1.0 (default 0.62)
  quality: QualityPreset;
  seed: number;
  showRiver: boolean;
  showGlaciers: boolean;
  showVegetation: boolean;
}

export interface QualitySpec {
  id: QualityPreset;
  label: string;
  segX: number;
  segZ: number;
  erosionDrops: number;
  thermalIterations: number;
  vegetationCount: number;
}

export const QUALITY_SPECS: Record<QualityPreset, QualitySpec> = {
  low: {
    id: 'low',
    label: 'Low (128×80)',
    segX: 128,
    segZ: 80,
    erosionDrops: 4500,
    thermalIterations: 4,
    vegetationCount: 1400,
  },
  medium: {
    id: 'medium',
    label: 'Medium (224×140)',
    segX: 224,
    segZ: 140,
    erosionDrops: 12000,
    thermalIterations: 6,
    vegetationCount: 3600,
  },
  high: {
    id: 'high',
    label: 'High (320×200)',
    segX: 320,
    segZ: 200,
    erosionDrops: 22000,
    thermalIterations: 8,
    vegetationCount: 6500,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra (448×280)',
    segX: 448,
    segZ: 280,
    erosionDrops: 36000,
    thermalIterations: 10,
    vegetationCount: 10000,
  },
};

export interface RiverPoint {
  x: number;
  y: number;
  z: number;
  width: number;
  flow: number;
}

export interface TerrainStats {
  minElevationM: number;
  maxElevationM: number;
  meanElevationM: number;
  peakLeftM: number;
  peakRightM: number;
  landAreaKm2: number;
  waterAreaKm2: number;
  snowGlacierAreaKm2: number;
  vertexCount: number;
  triangleCount: number;
  generationMs: number;
}

export interface TerrainData {
  cols: number;
  rows: number;
  widthM: number;
  depthM: number;
  /** Row-major [row * cols + col], z from -depth/2 to +depth/2, x from -width/2 to +width/2 */
  elevations: Float32Array;
  /** Local slope angle in degrees [0..90] */
  slopesDeg: Float32Array;
  /** Normalized log-scaled hydrological flow accumulation [0..1] */
  flowAccum: Float32Array;
  /** Glacier & perennial cirque ice mask [0..1] */
  glacierMask: Float32Array;
  /** Main central valley river centerline */
  riverPath: RiverPoint[];
  /** Tributary streams feeding into the central river */
  tributaryPaths: RiverPoint[][];
  stats: TerrainStats;
}

export interface CursorProbe {
  xM: number;
  zM: number;
  elevationM: number;
  slopeDeg: number;
  flowAccum: number;
  biome: string;
}

export interface CrossSectionSample {
  coordM: number;
  elevationM: number;
  slopeDeg: number;
  flowAccum: number;
}

export const DEFAULT_TERRAIN_PARAMS: TerrainParams = {
  widthM: 10000,
  depthM: 6000,
  maxElevationM: 4320,
  mountainHeightScale: 1.0,
  seaLevelM: 0,
  snowCoverage: 0.56,
  erosionIntensity: 0.62,
  quality: 'high',
  seed: 2026,
  showRiver: true,
  showGlaciers: true,
  showVegetation: true,
};
