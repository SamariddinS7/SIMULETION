import * as THREE from 'three';
import { AnalysisMode, TerrainData, TerrainParams } from '../terrain/types';

// 1 Three.js scene unit = 10 meters (10,000m -> 1,000 units; 4,320m -> 432 units)
export const SCENE_SCALE = 0.1;

export const ANALYSIS_MODE_INDEX: Record<AnalysisMode, number> = {
  realistic: 0,
  heightmap: 1,
  heatmap: 2,
  slope: 3,
  wireframe: 4,
  drainage: 5,
  snow_glacier: 6,
  cross_section: 7,
};

export interface TerrainUniforms {
  uSeaLevel: { value: number };
  uSnowCoverage: { value: number };
  uShowGlaciers: { value: number };
  uMaxElev: { value: number };
  uAnalysisMode: { value: number };
  uSliceEnabled: { value: number };
  uSliceAxis: { value: number }; // 0 = X-profile (constant Z), 1 = Z-profile (constant X)
  uSliceCoordM: { value: number };
}

/**
 * Generates a tileable procedural rock/soil normal map & roughness map in memory (zero 404s).
 */
export function createTerrainDetailTextures(anisotropy: number): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;
  const hImg = hCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const hash = (ix: number, iy: number) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  const tileNoise = (nx: number, ny: number, period: number) => {
    const px = ((nx * period) % period + period) % period;
    const py = ((ny * period) % period + period) % period;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = px - x0;
    const fy = py - y0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0);
    const b = hash(x1, y0);
    const c = hash(x0, y1);
    const d = hash(x1, y1);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const v =
        tileNoise(nx, ny, 8) * 0.45 +
        tileNoise(nx, ny, 16) * 0.28 +
        tileNoise(nx, ny, 32) * 0.17 +
        tileNoise(nx, ny, 64) * 0.1;
      heights[y * size + x] = v;
      const rByte = Math.round(185 + (1 - v) * 62);
      const idx = (y * size + x) * 4;
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  // Sobel gradient -> normal map
  const strength = 2.4;
  const sample = (x: number, y: number) =>
    heights[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        (sample(x + 1, y - 1) +
          2 * sample(x + 1, y) +
          sample(x + 1, y + 1) -
          (sample(x - 1, y - 1) + 2 * sample(x - 1, y) + sample(x - 1, y + 1))) *
        strength;
      const dy =
        (sample(x - 1, y + 1) +
          2 * sample(x, y + 1) +
          sample(x + 1, y + 1) -
          (sample(x - 1, y - 1) + 2 * sample(x, y - 1) + sample(x + 1, y - 1))) *
        strength;
      const nz = 1.0;
      const len = Math.hypot(dx, dy, nz) || 1;
      const idx = (y * size + x) * 4;
      hImg.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      hImg.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      hImg.data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      hImg.data[idx + 3] = 255;
    }
  }
  hCtx.putImageData(hImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(hCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(36, 24);
  normalMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(36, 24);
  roughnessMap.anisotropy = anisotropy;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Builds indexed BufferGeometry from TerrainData at the specified coordinate scale.
 * Use scale = SCENE_SCALE (0.1) for Three.js viewport, or scale = 1.0 for metric exports.
 */
export function buildTerrainGeometry(
  data: TerrainData,
  scale = SCENE_SCALE
): THREE.BufferGeometry {
  const { cols, rows, widthM, depthM, elevations, slopesDeg, flowAccum, glacierMask } = data;
  const segX = cols - 1;
  const segZ = rows - 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  for (let r = 0; r < rows; r++) {
    const v = r / segZ;
    const zM = -depthM * 0.5 + v * depthM;
    for (let c = 0; c < cols; c++) {
      const u = c / segX;
      const xM = -widthM * 0.5 + u * widthM;
      const idx = r * cols + c;
      const yM = elevations[idx];

      positions[idx * 3] = xM * scale;
      positions[idx * 3 + 1] = yM * scale;
      positions[idx * 3 + 2] = zM * scale;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  const indexCount = segX * segZ * 6;
  const indices =
    vertCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  let ptr = 0;
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < segX; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;

      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;

      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = e;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aElevation', new THREE.BufferAttribute(new Float32Array(elevations), 1));
  geo.setAttribute('aSlopeDeg', new THREE.BufferAttribute(new Float32Array(slopesDeg), 1));
  geo.setAttribute('aFlowAccum', new THREE.BufferAttribute(new Float32Array(flowAccum), 1));
  geo.setAttribute('aGlacier', new THREE.BufferAttribute(new Float32Array(glacierMask), 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates the physically-based Terrain MeshStandardMaterial extended via onBeforeCompile
 * with multi-biome geological shading + real-time analysis mode shaders.
 */
export function createTerrainMaterial(
  detailTextures: { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture },
  params: TerrainParams,
  maxElevM: number,
  mode: AnalysisMode,
  sliceAxis: 'x' | 'z',
  sliceCoordM: number
): { material: THREE.MeshStandardMaterial; uniforms: TerrainUniforms } {
  const uniforms: TerrainUniforms = {
    uSeaLevel: { value: params.seaLevelM },
    uSnowCoverage: { value: params.snowCoverage },
    uShowGlaciers: { value: params.showGlaciers ? 1.0 : 0.0 },
    uMaxElev: { value: Math.max(500, maxElevM) },
    uAnalysisMode: { value: ANALYSIS_MODE_INDEX[mode] },
    uSliceEnabled: { value: mode === 'cross_section' ? 1.0 : 0.0 },
    uSliceAxis: { value: sliceAxis === 'x' ? 0.0 : 1.0 },
    uSliceCoordM: { value: sliceCoordM },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: detailTextures.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: detailTextures.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
    wireframe: mode === 'wireframe',
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSeaLevel = uniforms.uSeaLevel;
    shader.uniforms.uSnowCoverage = uniforms.uSnowCoverage;
    shader.uniforms.uShowGlaciers = uniforms.uShowGlaciers;
    shader.uniforms.uMaxElev = uniforms.uMaxElev;
    shader.uniforms.uAnalysisMode = uniforms.uAnalysisMode;
    shader.uniforms.uSliceEnabled = uniforms.uSliceEnabled;
    shader.uniforms.uSliceAxis = uniforms.uSliceAxis;
    shader.uniforms.uSliceCoordM = uniforms.uSliceCoordM;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aElevation;
        attribute float aSlopeDeg;
        attribute float aFlowAccum;
        attribute float aGlacier;
        varying float vElevM;
        varying float vSlopeDeg;
        varying float vFlowAccum;
        varying float vGlacier;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vElevM = aElevation;
        vSlopeDeg = aSlopeDeg;
        vFlowAccum = aFlowAccum;
        vGlacier = aGlacier;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSeaLevel;
        uniform float uSnowCoverage;
        uniform float uShowGlaciers;
        uniform float uMaxElev;
        uniform float uAnalysisMode;
        uniform float uSliceEnabled;
        uniform float uSliceAxis;
        uniform float uSliceCoordM;

        varying float vElevM;
        varying float vSlopeDeg;
        varying float vFlowAccum;
        varying float vGlacier;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        float tHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float tNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(tHash(i + vec2(0.0, 0.0)), tHash(i + vec2(1.0, 0.0)), u.x),
            mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float tFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * tNoise(p);
            p *= 2.04;
            a *= 0.5;
          }
          return v;
        }

        vec3 heatmapRamp(float t) {
          vec3 c0 = vec3(0.005, 0.025, 0.14);
          vec3 c1 = vec3(0.008, 0.28, 0.44);
          vec3 c2 = vec3(0.035, 0.48, 0.11);
          vec3 c3 = vec3(0.82, 0.58, 0.03);
          vec3 c4 = vec3(0.88, 0.13, 0.02);
          vec3 c5 = vec3(0.95, 0.92, 0.96);
          if (t < 0.2) return mix(c0, c1, t / 0.2);
          if (t < 0.4) return mix(c1, c2, (t - 0.2) / 0.2);
          if (t < 0.65) return mix(c2, c3, (t - 0.4) / 0.25);
          if (t < 0.85) return mix(c3, c4, (t - 0.65) / 0.2);
          return mix(c4, c5, clamp((t - 0.85) / 0.15, 0.0, 1.0));
        }

        vec3 slopeRamp(float deg) {
          float t = pow(clamp(deg / 84.0, 0.0, 1.0), 1.65);
          vec3 c0 = vec3(0.010, 0.018, 0.14);
          vec3 c1 = vec3(0.008, 0.34, 0.58);
          vec3 c2 = vec3(0.048, 0.56, 0.14);
          vec3 c3 = vec3(0.90, 0.42, 0.025);
          vec3 c4 = vec3(0.85, 0.03, 0.12);
          if (t < 0.28) return mix(c0, c1, t / 0.28);
          if (t < 0.54) return mix(c1, c2, (t - 0.28) / 0.26);
          if (t < 0.80) return mix(c2, c3, (t - 0.54) / 0.26);
          return mix(c3, c4, (t - 0.80) / 0.20);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Convert scene units back to true metric XZ for consistent detail scales
        vec2 metricXZ = vTerrainWorldPos.xz * 10.0;
        vec3 wn = normalize(vTerrainWorldNormal);
        float slopeAmt = clamp(1.0 - max(0.0, wn.y), 0.0, 1.0);
        float fbmMacro = tFbm(metricXZ * 0.0008);
        float fbmMed = tFbm(metricXZ * 0.0028 + vec2(4.1, 2.3));
        float fbmFine = tFbm(metricXZ * 0.011);

        int mode = int(floor(uAnalysisMode + 0.5));
        float altAboveSea = vElevM - uSeaLevel;

        if (mode == 1) {
          // Grayscale Heightmap
          float g = pow(clamp(vElevM / uMaxElev, 0.0, 1.0), 1.6);
          diffuseColor.rgb = vec3(g);
        } else if (mode == 2) {
          // Elevation Heatmap
          float t = clamp((vElevM - uSeaLevel + 40.0) / (uMaxElev + 40.0), 0.0, 1.0);
          diffuseColor.rgb = heatmapRamp(t);
        } else if (mode == 3) {
          // Slope Analysis
          diffuseColor.rgb = slopeRamp(vSlopeDeg);
        } else if (mode == 4) {
          // Wireframe technical cyan-navy
          float hT = clamp(vElevM / uMaxElev, 0.0, 1.0);
          diffuseColor.rgb = mix(vec3(0.008, 0.045, 0.11), vec3(0.06, 0.68, 0.96), hT);
        } else if (mode == 5) {
          // Water Flow / Drainage Network
          float flow = smoothstep(0.12, 0.64, vFlowAccum);
          vec3 darkBasin = mix(vec3(0.005, 0.010, 0.025), vec3(0.012, 0.028, 0.062), clamp(vElevM / uMaxElev, 0.0, 1.0));
          vec3 flowGlow = mix(vec3(0.012, 0.22, 0.56), vec3(0.14, 0.88, 1.0), smoothstep(0.32, 0.84, vFlowAccum));
          diffuseColor.rgb = mix(darkBasin, flowGlow, flow);
        } else if (mode == 6) {
          // Snow & Glacier Distribution
          float snowLine = mix(2950.0, 1480.0, uSnowCoverage) + slopeAmt * 950.0 + (fbmMacro - 0.5) * 280.0;
          float snowMask = smoothstep(snowLine, snowLine + 340.0, vElevM) * (1.0 - smoothstep(0.42, 0.68, slopeAmt));
          float gMask = vGlacier * uShowGlaciers;
          vec3 slateBase = vec3(0.018, 0.026, 0.042) * (0.75 + 0.35 * fbmFine);
          vec3 iceCol = vec3(0.045, 0.44, 0.92);
          vec3 snowCol = vec3(0.92, 0.96, 1.0);
          diffuseColor.rgb = mix(slateBase, iceCol, clamp(gMask * 1.15, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, clamp(snowMask, 0.0, 1.0));
        } else {
          // Realistic 3D Terrain (Linear RGB calibrated for ACESFilmic + SRGBOutput)
          vec3 seabedCol = vec3(0.008, 0.048, 0.068);
          vec3 wetSand = vec3(0.24, 0.18, 0.10);
          vec3 drySand = vec3(0.58, 0.47, 0.28);
          vec3 grassLow = vec3(0.055, 0.145, 0.022);
          vec3 forestMid = vec3(0.018, 0.058, 0.011);
          vec3 alpineMeadow = vec3(0.11, 0.145, 0.036);
          vec3 graniteDark = vec3(0.036, 0.039, 0.045);
          vec3 graniteLight = vec3(0.21, 0.19, 0.165);
          vec3 rockWarm = vec3(0.145, 0.115, 0.082);

          // 1. Coastal seabed -> sandy beach -> lush green foothills
          vec3 col = seabedCol;
          if (altAboveSea > -3.0) {
            float beachT = smoothstep(-3.0, 3.0, altAboveSea);
            vec3 sand = mix(wetSand, drySand, smoothstep(0.0, 6.0, altAboveSea));
            col = mix(seabedCol, sand, beachT);
          }

          if (altAboveSea > 5.0) {
            float vegIn = smoothstep(5.0, 34.0, altAboveSea);
            vec3 canopy = mix(forestMid, grassLow, fbmMacro * 0.65 + fbmFine * 0.35);
            canopy = mix(canopy, alpineMeadow, smoothstep(680.0, 1450.0, altAboveSea) * 0.72);
            col = mix(col, canopy, vegIn);
          }

          // 2. Exposed fractured granite & strata on steep cliffs & high elevation (> 950m)
          float elevRock = smoothstep(920.0, 1750.0, vElevM);
          float slopeRock = smoothstep(0.14, 0.32, slopeAmt);
          float rockMask = clamp(max(elevRock, slopeRock * smoothstep(28.0, 220.0, altAboveSea)), 0.0, 1.0);

          float strata = 0.5 + 0.5 * sin(vElevM * 0.032 + metricXZ.x * 0.0018 - metricXZ.y * 0.0014);
          vec3 rockCol = mix(graniteDark, graniteLight, fbmMed * 0.65 + fbmFine * 0.35);
          rockCol = mix(rockCol, rockWarm, strata * 0.28);
          rockCol *= mix(1.0, 0.68, smoothstep(0.32, 0.85, vFlowAccum));
          col = mix(col, rockCol, rockMask);

          // 3. Crevassed cyan-blue alpine glaciers in cirques
          float gMask = vGlacier * uShowGlaciers * smoothstep(1350.0, 2000.0, altAboveSea);
          if (gMask > 0.01) {
            float crev = abs(tFbm(metricXZ * 0.009 + vec2(fbmMed * 2.0)) - 0.5) * 2.0;
            float crevLine = 1.0 - smoothstep(0.04, 0.18, crev);
            vec3 glacierCol = mix(vec3(0.22, 0.54, 0.84), vec3(0.68, 0.86, 0.98), fbmFine);
            glacierCol = mix(glacierCol, vec3(0.045, 0.20, 0.48), crevLine * 0.7);
            col = mix(col, glacierCol, clamp(gMask * 0.96, 0.0, 0.96));
          }

          // 4. Crisp white snowpack above snowline (sheds off sheer granite cliff faces)
          float aspectShade = clamp(0.5 + 0.5 * (-wn.z * 0.55 + wn.x * 0.35), 0.0, 1.0);
          float snowLine = mix(2950.0, 1480.0, uSnowCoverage) + slopeAmt * 950.0 - aspectShade * 180.0 + (fbmMacro - 0.5) * 280.0;
          float snowSlopeCut = 1.0 - smoothstep(0.42, 0.68, slopeAmt);
          float snowMask = smoothstep(snowLine, snowLine + 340.0, vElevM) * snowSlopeCut * smoothstep(0.0, 0.18, uSnowCoverage + 0.01);
          if (snowMask > 0.01) {
            vec3 crispSnow = mix(vec3(0.68, 0.79, 0.92), vec3(0.96, 0.98, 1.0), 0.45 + fbmFine * 0.55);
            col = mix(col, crispSnow, clamp(snowMask, 0.0, 0.96));
          }

          // Riverbed wet dark shingle in main valley channel
          float wetChannel = smoothstep(0.45, 0.84, vFlowAccum) * (1.0 - smoothstep(1400.0, 2300.0, vElevM));
          col = mix(col, vec3(0.025, 0.055, 0.068), wetChannel * 0.65);

          diffuseColor.rgb = col;
        }

        // Cross-section glowing cyan slice line directly on terrain
        if (uSliceEnabled > 0.5) {
          float coordM = uSliceAxis < 0.5 ? metricXZ.y : metricXZ.x;
          float dist = abs(coordM - uSliceCoordM);
          float lineMask = 1.0 - smoothstep(18.0, 52.0, dist);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.85, 1.0), lineMask * 0.9);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rSlope = clamp(1.0 - max(0.0, normalize(vTerrainWorldNormal).y), 0.0, 1.0);
        float rSnow = smoothstep(2300.0, 3100.0, vElevM) * (1.0 - smoothstep(0.32, 0.48, rSlope));
        float rIce = vGlacier * uShowGlaciers;
        roughnessFactor = mix(roughnessFactor, 0.52, rSnow * 0.72);
        roughnessFactor = mix(roughnessFactor, 0.22, rIce * 0.82);`
      );
  };

  material.customProgramCacheKey = () => 'alpinetwin-terrain-pbr-analysis-v1';

  return { material, uniforms };
}
