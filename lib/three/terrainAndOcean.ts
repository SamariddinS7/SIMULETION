import * as THREE from 'three';
import {
  DAM_TAILWATER_SURFACE_Y,
  damArchOffsetAt,
  damReservoirUpstreamStopX,
  getGlacialDamInfo,
  getMacroTerrainGrid,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  getTributaryStreams,
  macroCoastlineX,
  macroIslandNormalizedDist,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  mountainLakeNormalizedDist,
  sampleMacroTerrainMeshY,
  sampleTributaryPointAt,
  UNIFIED_WATER_PALETTE,
  upperRiverSurfaceY,
} from '../sim/hydrology';
import { ScenarioDefinition } from '../sim/types';
import type { PbrMaterialSuite } from './pbrMaterials';

// Non-linear signed stretch concentrates vertex density inside the active SAR rescue valley
function signedStretch(u: number, halfExtent: number, power: number): number {
  const s = u < 0 ? -1 : 1;
  const a = Math.abs(u);
  return halfExtent * s * (0.042 * a + 0.958 * Math.pow(a, power));
}

// ============================================================================
// 1. 10x Macro Terrain Mesh (Continuous Layered Mountains + Full Green Turf)
//    Uses shared synchronized grid so 3D triangles match sampleMacroTerrainMeshY 1:1
// ============================================================================
export function buildMacroTerrainMesh(
  scenario: ScenarioDefinition,
  soilMaps: {
    map: THREE.CanvasTexture;
    normalMap?: THREE.CanvasTexture;
    roughnessMap?: THREE.CanvasTexture;
  },
  pbrSuite?: PbrMaterialSuite
): THREE.Mesh {
  const grid = getMacroTerrainGrid(scenario);
  const segX = grid.segX;
  const segZ = grid.segZ;

  const geo = new THREE.PlaneGeometry(2, 2, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  const cols = segX + 1;

  for (let iz = 0; iz <= segZ; iz++) {
    const z = grid.zs[iz];
    const rowOff = iz * cols;
    for (let ix = 0; ix <= segX; ix++) {
      const idx = rowOff + ix;
      const x = grid.xs[ix];
      const y = grid.heights[idx];
      pos.setXYZ(idx, x, y, z);
      uvAttr.setXY(idx, x * 0.045, z * 0.045);
    }
  }
  uvAttr.needsUpdate = true;
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);

  const cRiverSilt = new THREE.Color(0x162020);
  const cShelfSand = new THREE.Color(0x2a352d);
  const cWetMud = new THREE.Color(0x221b15);
  const cBeachSand = new THREE.Color(0x8e7952);
  const cGravel = new THREE.Color(0x3c3730);
  const cLushMeadow = new THREE.Color(0x224418);
  const cFoothillOlive = new THREE.Color(0x2d481e);
  const cAlpineRock = new THREE.Color(0x464542);
  const cDarkCliff = new THREE.Color(0x282b30);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = Math.max(0, Math.min(1, normAttr.getY(i)));
    const slope = 1 - ny;

    const eastCoastProx = Math.max(0, Math.min(1, (x - 420) / 360));
    const outerCoastProx = Math.max(0, Math.min(1, (macroIslandNormalizedDist(x, z, scenario.id) - 0.86) / 0.14));
    const coastProximity = Math.max(eastCoastProx, outerCoastProx);

    if (y < -0.3) {
      const shelfMix = Math.max(Math.max(0, Math.min(1, (x - 180) / 700)), outerCoastProx);
      tmp.copy(cRiverSilt).lerp(cShelfSand, shelfMix);
    } else if (y < 0.35) {
      const t = (y + 0.3) / 0.65;
      tmp.copy(cRiverSilt).lerp(cWetMud, t);
      if (coastProximity > 0.1) tmp.lerp(cBeachSand, coastProximity * 0.9);
    } else if (y < 6.5 && coastProximity > 0.2) {
      const sandT = Math.min(1, (6.5 - y) / 5.8) * coastProximity;
      tmp.copy(cLushMeadow).lerp(cBeachSand, sandT * 0.94);
    } else if (y < 1.6) {
      const t = Math.max(0, Math.min(1, (y - 0.35) / 1.25));
      tmp.copy(cGravel).lerp(cLushMeadow, t);
    } else if (y < 760) {
      const t = Math.max(0, Math.min(1, (y - 1.6) / 758));
      tmp.copy(cLushMeadow).lerp(cFoothillOlive, t * 0.78);
      if (slope > 0.24) {
        tmp.lerp(cAlpineRock, Math.min(0.88, (slope - 0.24) * 2.7));
      }
    } else if (y < 1680) {
      const t = Math.max(0, Math.min(1, (y - 760) / 920));
      tmp.copy(cFoothillOlive).lerp(cAlpineRock, t * 0.85);
      if (slope > 0.2) {
        tmp.lerp(cDarkCliff, Math.min(0.86, (slope - 0.2) * 2.4));
      }
    } else {
      tmp.copy(cAlpineRock).lerp(cDarkCliff, Math.min(0.75, slope * 1.45));
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: soilMaps.normalMap ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: soilMaps.roughnessMap ?? null,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.02,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('wet_soil', mat, {
      albedo: false,
      normal: true,
      roughness: true,
      normalScale: 0.68,
    });
  }

  const damZ = getGlacialDamInfo(scenario).z;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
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
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }
        float tRidgedCrag(vec2 p) {
          float sum = 0.0;
          float a = 0.52;
          for (int i = 0; i < 3; i++) {
            float n = 1.0 - abs(2.0 * tNoise(p) - 1.0);
            sum += n * n * a;
            p = mat2(0.8, -0.6, 0.6, 0.8) * (p * 2.25);
            a *= 0.48;
          }
          return sum;
        }
        vec3 triWeights(vec3 wn) {
          vec3 w = pow(abs(wn), vec3(4.0));
          return w / max(w.x + w.y + w.z, 1e-5);
        }
        float triplanarFbm(vec3 wp, vec3 w, float scale) {
          return tFbm(wp.yz * scale) * w.x +
                 tFbm(wp.xz * scale) * w.y +
                 tFbm(wp.xy * scale) * w.z;
        }
        float triplanarCrag(vec3 wp, vec3 w, float scale) {
          return tRidgedCrag(wp.yz * scale) * w.x +
                 tRidgedCrag(wp.xz * scale) * w.y +
                 tRidgedCrag(wp.xy * scale) * w.z;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float alt = vTerrainWorldPos.y;
        vec3 wn = normalize(vTerrainWorldNormal);
        vec3 triW = triWeights(wn);

        // Distance-gated 3D triplanar crag relief projected onto the surface tangent plane (zero vertical wall streaking)
        float terrainCamDist = length(cameraPosition - vTerrainWorldPos);
        float cragMask = clamp(max(smoothstep(0.12, 0.32, 1.0 - max(0.0, wn.y)), smoothstep(550.0, 1550.0, alt)), 0.0, 1.0);
        float cragScale = 0.0095;
        float cragEps = 14.0;
        float cragC = cragMask > 0.01 ? triplanarCrag(vTerrainWorldPos, triW, cragScale) : 0.45;
        vec3 cragGrad = vec3(0.0);
        if (cragMask > 0.01 && terrainCamDist < 3200.0) {
          float cragDx = triplanarCrag(vTerrainWorldPos + vec3(cragEps, 0.0, 0.0), triW, cragScale) - cragC;
          float cragDy = triplanarCrag(vTerrainWorldPos + vec3(0.0, cragEps, 0.0), triW, cragScale) - cragC;
          float cragDz = triplanarCrag(vTerrainWorldPos + vec3(0.0, 0.0, cragEps), triW, cragScale) - cragC;
          cragGrad = vec3(cragDx, cragDy, cragDz);
          cragGrad -= wn * dot(cragGrad, wn);
        }
        float cragDistFade = 1.0 - smoothstep(2200.0, 3200.0, terrainCamDist);
        vec3 craggyWorldNormal = normalize(wn - cragGrad * (4.2 * cragMask * cragDistFade));

        float slopeAmt = clamp(1.0 - max(0.0, wn.y), 0.0, 1.0);
        float microSlopeAmt = clamp(1.0 - max(0.0, craggyWorldNormal.y), 0.0, 1.0);
        float sunSlope = clamp(dot(craggyWorldNormal, normalize(vec3(0.58, 0.65, -0.45))), 0.0, 1.0);
        float aspectShade = clamp(0.5 + 0.5 * (-craggyWorldNormal.z * 0.55 - craggyWorldNormal.x * 0.45), 0.0, 1.0);

        float fbmMacro = triplanarFbm(vTerrainWorldPos, triW, 0.0012);
        float fbmLarge = triplanarFbm(vTerrainWorldPos + vec3(310.0, 95.0, 170.0), triW, 0.0044);
        float fbmDetail = terrainCamDist < 3600.0
          ? mix(0.5, triplanarFbm(vTerrainWorldPos, triW, 0.024), 1.0 - smoothstep(2400.0, 3600.0, terrainCamDist))
          : 0.5;
        float fbmMicro = terrainCamDist < 1200.0
          ? mix(0.5, triplanarFbm(vTerrainWorldPos, triW, 0.082), 1.0 - smoothstep(700.0, 1200.0, terrainCamDist))
          : 0.5;

        // 1. Craggy Weathered Alpine Granite & Slate Bedrock (3D triplanar detail, crisp fractures)
        vec3 slateGully = vec3(0.038, 0.043, 0.052);
        vec3 weatheredTaupe = vec3(0.118, 0.106, 0.092);
        vec3 highGranite = vec3(0.094, 0.099, 0.108);
        vec3 screeCol = vec3(0.070, 0.066, 0.058);

        float rockTone = clamp(sunSlope * 0.68 + cragC * 0.32, 0.0, 1.0);
        vec3 graniteRock = mix(slateGully, weatheredTaupe, smoothstep(0.20, 0.78, rockTone));
        graniteRock = mix(graniteRock, highGranite, smoothstep(1300.0, 2900.0, alt) * 0.48);
        graniteRock = mix(graniteRock, screeCol, (1.0 - smoothstep(0.14, 0.34, microSlopeAmt)) * 0.32);
        float creviceShade = 0.68 + 0.38 * fbmDetail + 0.18 * fbmMicro - 0.16 * smoothstep(0.24, 0.58, microSlopeAmt);
        graniteRock *= clamp(creviceShade, 0.50, 1.25);

        float rockSlopeExpose = smoothstep(0.16, 0.32, microSlopeAmt);
        float rockAltExpose = smoothstep(980.0, 1780.0, alt);
        float rockExpose = clamp(max(rockSlopeExpose, rockAltExpose * 0.96), 0.0, 1.0);
        if (alt > 4.0) {
          diffuseColor.rgb = mix(diffuseColor.rgb, graniteRock, rockExpose * 0.97);
        }

        // 2. Lush Olive-Emerald Green Foothills & Organic Valley Grass (0.4m .. ~1,650m)
        // Expose craggy granite rock & gravel scour banks inside the Dam Canyon Gorge [-2360 .. -1740]
        float damZDelta = abs(vTerrainWorldPos.z - (${damZ.toFixed(1)}));
        float inDamCanyon = (1.0 - smoothstep(-1820.0, -1720.0, vTerrainWorldPos.x)) *
                            smoothstep(-2420.0, -2310.0, vTerrainWorldPos.x) *
                            (1.0 - smoothstep(105.0, 168.0, damZDelta)) *
                            (1.0 - smoothstep(412.0, 448.0, alt));
        vec2 islandRel = vec2(vTerrainWorldPos.x + 3600.0, vTerrainWorldPos.z);
        float islandRx = islandRel.x >= 0.0 ? 6000.0 : 4800.0;
        float islandNormR = length(vec2(islandRel.x / islandRx, islandRel.y / 5100.0));
        float outerIslandCoast = smoothstep(0.84, 0.98, islandNormR);
        float coastProx = max(smoothstep(450.0, 740.0, vTerrainWorldPos.x), outerIslandCoast);
        float beachSlopeKeep = 1.0 - smoothstep(0.20, 0.40, microSlopeAmt);
        float coastSandZone = coastProx * (1.0 - smoothstep(2.8, 7.2, alt)) * mix(1.0, beachSlopeKeep, outerIslandCoast);
        float grassUpperEdge = 1580.0 + (fbmMacro - 0.5) * 420.0 - microSlopeAmt * 740.0;
        float grassAltMask = smoothstep(0.35, 2.0, alt) * (1.0 - smoothstep(grassUpperEdge - 360.0, grassUpperEdge + 160.0, alt));
        float grassSlopeMask = 1.0 - smoothstep(0.19, 0.36, microSlopeAmt + (fbmLarge - 0.5) * 0.08);
        float rockySpurBreakup = 1.0 - smoothstep(0.68, 0.86, cragC * 0.55 + fbmDetail * 0.45) * smoothstep(260.0, 1050.0, alt) * 0.72;
        float turfMask = grassAltMask * grassSlopeMask * (1.0 - coastSandZone) * rockySpurBreakup * (1.0 - inDamCanyon * 0.96);

        if (turfMask > 0.01) {
          vec3 deepFoothillGreen = vec3(0.015, 0.044, 0.009);
          vec3 lushMeadowOlive = vec3(0.027, 0.058, 0.013);
          vec3 sunlitHillGrass = vec3(0.046, 0.070, 0.017);
          vec3 alpineMoss = vec3(0.024, 0.042, 0.014);

          vec3 turfColor = mix(deepFoothillGreen, lushMeadowOlive, smoothstep(0.25, 0.72, fbmLarge));
          turfColor = mix(turfColor, sunlitHillGrass, smoothstep(0.42, 0.84, fbmDetail * 0.52 + sunSlope * 0.48) * 0.65);
          turfColor = mix(turfColor, alpineMoss, smoothstep(550.0, 1450.0, alt) * 0.55);
          turfColor *= (0.76 + 0.28 * fbmMacro + 0.16 * fbmMicro);
          diffuseColor.rgb = mix(diffuseColor.rgb, turfColor, clamp(turfMask * 0.96, 0.0, 0.98));
        }

        // 3. Sandy Coastal Shoreline around bays and estuary (extends into shallow water seabed)
        if (coastSandZone > 0.01 && alt > -3.8) {
          vec3 warmSand = mix(vec3(0.19, 0.155, 0.112), vec3(0.27, 0.225, 0.162), fbmDetail);
          float depthTaper = alt < -0.2 ? smoothstep(-3.8, -0.2, alt) : 1.0;
          diffuseColor.rgb = mix(diffuseColor.rgb, warmSand, coastSandZone * 0.92 * depthTaper);
        }

        // 4. Crisp Pure White Alpine Snowfields & Hanging Cirque Glaciers (>1,700m)
        float snowLine = 1700.0 + microSlopeAmt * 1380.0 - aspectShade * 165.0 + (fbmMacro - 0.5) * 350.0;
        float snowSlopeCut = 1.0 - smoothstep(0.29, 0.46, microSlopeAmt);
        float snowCover = smoothstep(snowLine, snowLine + 300.0, alt) * snowSlopeCut;

        float glacierTongue = smoothstep(1820.0, 2180.0, alt) * (1.0 - smoothstep(2750.0, 3250.0, alt)) * (1.0 - smoothstep(0.18, 0.35, microSlopeAmt)) * smoothstep(0.45, 0.72, fbmLarge);
        if (glacierTongue > 0.01) {
          vec3 iceTint = mix(vec3(0.24, 0.40, 0.52), vec3(0.48, 0.60, 0.70), fbmDetail);
          diffuseColor.rgb = mix(diffuseColor.rgb, iceTint, glacierTongue * 0.58);
        }
        if (snowCover > 0.01) {
          vec3 shadowSnow = vec3(0.52, 0.59, 0.68);
          vec3 brightSnow = vec3(0.80, 0.84, 0.89);
          vec3 crispSnow = mix(shadowSnow, brightSnow, smoothstep(0.20, 0.74, sunSlope * 0.68 + fbmDetail * 0.32));
          diffuseColor.rgb = mix(diffuseColor.rgb, crispSnow, clamp(snowCover, 0.0, 0.98));
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 wnNorm = normalize(vTerrainWorldNormal);
        float wnSlope = clamp(1.0 - max(0.0, wnNorm.y), 0.0, 1.0);
        // Suppress stretched planar XZ soil normalMap on steep slopes & alpine cliffs
        float planarKeep = 1.0 - smoothstep(0.08, 0.24, wnSlope);
        normal = normalize(mix(normalize(vNormal), normal, planarKeep));

        float nCragMask = clamp(max(smoothstep(0.12, 0.32, wnSlope), smoothstep(500.0, 1550.0, vTerrainWorldPos.y)), 0.0, 1.0);
        if (nCragMask > 0.01) {
          vec3 nTriW = triWeights(wnNorm);
          float nScale = 0.0095;
          float nEps = 14.0;
          float nC = triplanarCrag(vTerrainWorldPos, nTriW, nScale);
          float nDx = triplanarCrag(vTerrainWorldPos + vec3(nEps, 0.0, 0.0), nTriW, nScale) - nC;
          float nDy = triplanarCrag(vTerrainWorldPos + vec3(0.0, nEps, 0.0), nTriW, nScale) - nC;
          float nDz = triplanarCrag(vTerrainWorldPos + vec3(0.0, 0.0, nEps), nTriW, nScale) - nC;
          vec3 nGrad = vec3(nDx, nDy, nDz);
          nGrad -= wnNorm * dot(nGrad, wnNorm);
          vec3 viewCragPerturb = (viewMatrix * vec4(-nGrad * (4.6 * nCragMask), 0.0)).xyz;
          normal = normalize(normal + viewCragPerturb);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rAlt = vTerrainWorldPos.y;
        float rSlope = clamp(1.0 - max(0.0, normalize(vTerrainWorldNormal).y), 0.0, 1.0);
        float rIce = smoothstep(1820.0, 2220.0, rAlt) * (1.0 - smoothstep(2850.0, 3300.0, rAlt)) * (1.0 - smoothstep(0.18, 0.35, rSlope));
        float rSnow = smoothstep(1780.0, 2500.0, rAlt) * (1.0 - smoothstep(0.30, 0.46, rSlope));
        roughnessFactor = mix(roughnessFactor, 0.30, rIce * 0.75);
        roughnessFactor = mix(roughnessFactor, 0.55, rSnow * 0.78);`
      );
  };
  mat.customProgramCacheKey = () => `hydrotwin-alpine-triplanar-v11-${scenario.id}`;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// ============================================================================
// 2A. Alpine Glacial Lake (Ko'l), Reservoir Embayment behind Dam,
//     3 Snowmelt Tributary Streams, Plunge Pool & Upper Gorge River Water Mesh
// ============================================================================
const WATERSHED_WATER_VERTEX_SHADER = `
  attribute vec3 aWaterInfo; // x: kind (0=lake/reservoir, 1=tributary, 2=upperRiver), y: edgeDist (0 edge .. 1 center), z: flowSlope
  attribute vec2 aStreamUv;  // x: cross metric distance (m), y: cumulative downstream distance (m)
  attribute float aElevGroup; // 0: locked headwaters, 1: lake/reservoir, 2: upper gorge tailwater
  uniform float time;
  uniform float currentSpeed;
  uniform float uFloodRise;
  uniform float uReservoirRise;
  uniform float uSurgeFrontX;
  uniform float uReservoirWaveAmp;
  varying vec3 vWorldPos;
  varying vec3 vWaterInfo;
  varying vec2 vStreamUv;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    if (aElevGroup > 0.5 && aElevGroup < 1.5) {
      wp.y += uReservoirRise;
      // Directional tsunami/landslide seiche waves + radial impact boil around reservoir hit zone
      float resWave = (
        sin(wp.x * 0.032 - time * 2.1 + wp.z * 0.014) * 0.58 +
        cos(wp.x * 0.068 + wp.z * 0.044 - time * 2.8) * 0.42
      ) * uReservoirWaveAmp * aWaterInfo.y;
      float impDist = length(wp.xz - vec2(-2175.0, -128.0));
      float splashEnvelope = exp(-impDist * 0.008) * max(0.0, uReservoirWaveAmp - 1.4);
      float radialSplash = sin(impDist * 0.14 - time * 5.6) * splashEnvelope * 0.92;
      wp.y += resWave + radialSplash;
    } else if (aElevGroup >= 1.5) {
      float behindFront = 1.0 - smoothstep(uSurgeFrontX - 75.0, uSurgeFrontX + 20.0, wp.x);
      float boreBump = exp(-pow((wp.x - uSurgeFrontX) / 48.0, 2.0)) * min(1.8, uFloodRise * 0.72);
      float riverWave = sin(wp.x * 0.048 - time * 4.2 + wp.z * 0.03) * 0.32 * min(1.0, uFloodRise) * aWaterInfo.y;
      wp.y += (uFloodRise * behindFront + boreBump + riverWave) * smoothstep(-2070.0, -1980.0, wp.x);
    }
    float wavePhaseA = wp.x * 0.048 - time * (1.4 + currentSpeed * 0.42) + wp.z * 0.036;
    float wavePhaseB = wp.x * 0.095 + wp.z * 0.082 - time * (1.8 + currentSpeed * 0.55);
    float rippleAmp = aWaterInfo.x < 0.5 ? 0.14 : 0.18;
    wp.y += (sin(wavePhaseA) * 0.65 + cos(wavePhaseB) * 0.35) * rippleAmp * aWaterInfo.y;
    vWorldPos = wp.xyz;
    vWaterInfo = aWaterInfo;
    vStreamUv = aStreamUv;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATERSHED_WATER_FRAGMENT_SHADER = `
  precision highp float;
  uniform float time;
  uniform float currentSpeed;
  uniform vec3 sunDir;
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 waterDeepCol;
  uniform vec3 waterMidCol;
  uniform vec3 waterShallowCol;

  varying vec3 vWorldPos;
  varying vec3 vWaterInfo;
  varying vec2 vStreamUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = mat2(0.8, -0.6, 0.6, 0.8) * (p * 2.08);
      a *= 0.48;
    }
    return v;
  }

  void main() {
    float kind = vWaterInfo.x;
    float centerDist = clamp(vWaterInfo.y, 0.0, 1.0);
    float flowSlope = vWaterInfo.z;
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(sunDir);

    // Uniform time advection eliminates spatial phase-shear seams across changing slopes
    float flowAdvect = time * (2.6 + currentSpeed * 1.15);

    float nWaveA = 0.0;
    float nWaveB = 0.0;
    float nDetail = 0.0;

    if (kind < 0.5) {
      // Reservoir & alpine lake: multi-directional wind wave spectrum
      vec2 lakeUv = vWorldPos.xz * 0.055;
      nWaveA = fbm3(lakeUv + vec2(-time * 0.16, time * 0.09));
      nWaveB = fbm3(lakeUv * 2.1 + vec2(time * 0.12, -time * 0.14));
      nDetail = noise(vWorldPos.xz * 0.24 - vec2(time * 0.35, time * 0.18));
    } else {
      // River & tributaries: true metric flow coordinates (never stretched by channel width!)
      vec2 metricUv = vec2(vStreamUv.x * 0.14, vStreamUv.y * 0.095 - flowAdvect * 0.28);
      nWaveA = fbm3(metricUv);
      nWaveB = fbm3(vec2(vStreamUv.x * 0.32 + 3.1, vStreamUv.y * 0.22 - flowAdvect * 0.52));
      nDetail = noise(vec2(vStreamUv.x * 0.78 - 1.7, vStreamUv.y * 0.55 - flowAdvect * 0.88));
    }

    vec3 N = normalize(vec3(
      (nWaveA - 0.5) * 0.24 + (nDetail - 0.5) * 0.12,
      1.0,
      (nWaveB - 0.5) * 0.24 + (nDetail - 0.5) * 0.12
    ));
    vec3 R = reflect(-V, N);
    float fresnel = mix(0.14, 0.88, pow(1.0 - max(0.0, dot(N, V)), 3.6));

    // Unified deep sea-lake palette across lake, tributaries, reservoir & upper gorge river
    vec3 baseWater = kind < 0.5
      ? mix(waterMidCol, waterDeepCol, smoothstep(0.10, 0.80, centerDist))
      : mix(waterShallowCol, waterDeepCol, smoothstep(0.10, 0.78, centerDist));

    vec3 skyRefl = mix(fogColor, vec3(0.18, 0.42, 0.65), clamp(R.y * 1.4, 0.0, 1.0));
    float spec = pow(max(0.0, dot(R, L)), 220.0) * 1.25 + pow(max(0.0, dot(R, L)), 40.0) * 0.12;
    vec3 col = mix(baseWater, skyRefl, fresnel * 0.60) + vec3(1.0, 0.95, 0.85) * spec;

    // Fine lacy turbulent whitewater foam (confined to steep gorge x < -520m)
    float rapidFade = kind > 1.5 ? (1.0 - smoothstep(-680.0, -520.0, vWorldPos.x)) : 1.0;
    float turbField = nWaveA * 0.45 + nWaveB * 0.35 + nDetail * 0.20;
    float boilStrength = kind > 0.5 ? smoothstep(0.56, 0.86, turbField + flowSlope * 0.14) : 0.0;
    float rapidFoam = boilStrength * (0.14 + flowSlope * 0.26) * rapidFade;
    float bankFoam = (1.0 - smoothstep(0.04, 0.18, centerDist)) * smoothstep(0.45, 0.78, nDetail) * 0.22 * rapidFade;
    col = mix(col, vec3(0.84, 0.91, 0.96), clamp(rapidFoam + bankFoam, 0.0, 0.68));

    float viewDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * viewDist * viewDist);
    col = mix(col, fogColor, clamp(fogFactor, 0.0, 1.0));

    // Seamless crossfade into main SAR river mesh across [-520 .. -480]
    float lowerJoinFade = kind > 1.5 ? smoothstep(-480.0, -520.0, vWorldPos.x) : 1.0;
    float edgeAlpha = kind < 0.5 ? smoothstep(0.0, 0.06, centerDist) : smoothstep(0.0, 0.10, centerDist);
    float alpha = edgeAlpha * lowerJoinFade * 0.97;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface WatershedWaterSystem {
  mesh: THREE.Mesh;
  applyDamGeometryBounds: (
    upstreamWallXAt?: ((zRel: number) => number) | null,
    downstreamToeX?: number | null
  ) => void;
  update: (
    elapsed: number,
    currentSpeed: number,
    floodRise?: number,
    reservoirRiseM?: number,
    surgeFrontX?: number | null,
    reservoirWaveAmp?: number
  ) => void;
  dispose: () => void;
}

export function buildWatershedLakeAndStreamsSystem(
  scenario: ScenarioDefinition,
  sunDir: THREE.Vector3,
  horizonHex: number,
  fogDensity: number
): WatershedWaterSystem {
  const positions: number[] = [];
  const waterInfos: number[] = [];
  const streamUvs: number[] = [];
  const elevGroups: number[] = [];
  const indices: number[] = [];
  let vertCursor = 0;

  // 1. Alpine Glacial Lake (Muzlik Ko'li) organic polar disc at MOUNTAIN_LAKE_SURFACE_Y
  const lake = getMountainLakeInfo(scenario);
  const dam = getGlacialDamInfo(scenario);
  const shiftZ =
    scenario.id === 'mountain_flash'
      ? 40
      : scenario.id === 'urban_flood'
        ? -30
        : scenario.id === 'coastal_island_surge'
          ? 15
          : 0;
  const lakeRings = 16;
  const lakeSegs = 64;
  const lakeCenterZ = lake.centerZ + shiftZ;

  // Center vertex
  positions.push(lake.centerX, lake.surfaceY + 0.12, lakeCenterZ);
  waterInfos.push(0, 1, 0);
  streamUvs.push(0, 0);
  elevGroups.push(1.0);
  const centerIdx = vertCursor++;

  // Search radial rings using mountainLakeNormalizedDist along each ray
  const ringStarts: number[] = [];
  for (let rIdx = 1; rIdx <= lakeRings; rIdx++) {
    const targetNorm = (rIdx / lakeRings) * 1.04;
    ringStarts.push(vertCursor);
    for (let sIdx = 0; sIdx < lakeSegs; sIdx++) {
      const ang = (sIdx / lakeSegs) * Math.PI * 2;
      const dxDir = Math.cos(ang);
      const dzDir = Math.sin(ang);
      let lo = 10;
      let hi = 720;
      for (let it = 0; it < 12; it++) {
        const mid = 0.5 * (lo + hi);
        const nd = mountainLakeNormalizedDist(
          lake.centerX + dxDir * mid,
          lakeCenterZ + dzDir * mid,
          scenario.id
        );
        if (nd < targetNorm) lo = mid;
        else hi = mid;
      }
      const rad = 0.5 * (lo + hi);
      positions.push(
        lake.centerX + dxDir * rad,
        lake.surfaceY + 0.12,
        lakeCenterZ + dzDir * rad
      );
      waterInfos.push(0, Math.max(0, 1 - targetNorm * 0.92), 0);
      streamUvs.push(dxDir, dzDir);
      elevGroups.push(1.0);
      vertCursor++;
    }
  }

  for (let sIdx = 0; sIdx < lakeSegs; sIdx++) {
    const nextS = (sIdx + 1) % lakeSegs;
    indices.push(centerIdx, ringStarts[0] + nextS, ringStarts[0] + sIdx);
  }
  for (let rIdx = 0; rIdx < lakeRings - 1; rIdx++) {
    const aRow = ringStarts[rIdx];
    const bRow = ringStarts[rIdx + 1];
    for (let sIdx = 0; sIdx < lakeSegs; sIdx++) {
      const nextS = (sIdx + 1) % lakeSegs;
      indices.push(aRow + sIdx, aRow + nextS, bRow + nextS);
      indices.push(aRow + sIdx, bRow + nextS, bRow + sIdx);
    }
  }

  // Helper to extrude a clean water ribbon along a 3D centerline with metric world-scale stream UVs
  const addRibbon = (
    pts: Array<{ x: number; y: number; z: number; hw: number; slope: number; edgeFade?: number }>,
    kind: number,
    elevGroup: number
  ) => {
    const crossSteps = 6;
    const baseVert = vertCursor;
    let cumDist = 0;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      if (i > 0) {
        cumDist += Math.hypot(cur.x - pts[i - 1].x, cur.z - pts[i - 1].z);
      }
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;

      for (let j = 0; j <= crossSteps; j++) {
        const u = (j / crossSteps) * 2 - 1; // [-1..1]
        const edgeDist = (1 - Math.abs(u)) * (cur.edgeFade ?? 1.0);
        const metricCrossM = u * cur.hw * 1.05;
        positions.push(
          cur.x + nx * metricCrossM,
          cur.y,
          cur.z + nz * metricCrossM
        );
        waterInfos.push(kind, edgeDist, cur.slope);
        streamUvs.push(metricCrossM, cumDist);
        elevGroups.push(elevGroup);
        vertCursor++;
      }
    }
    const stride = crossSteps + 1;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = 0; j < crossSteps; j++) {
        const a = baseVert + i * stride + j;
        const b = baseVert + i * stride + j + 1;
        const c = baseVert + (i + 1) * stride + j + 1;
        const d = baseVert + (i + 1) * stride + j;
        indices.push(a, b, c, a, c, d);
      }
    }
  };

  // 2. Build 3 Snowmelt Mountain Tributary Streams (locked inside carved gullies)
  const streams = getTributaryStreams(scenario);
  for (const stream of streams) {
    const steps = 120;
    const ribbonPts: Array<{ x: number; y: number; z: number; hw: number; slope: number; edgeFade?: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wp = sampleTributaryPointAt(stream, t);
      const nextWp = sampleTributaryPointAt(stream, Math.min(1, t + 0.02));
      const dx = Math.hypot(nextWp.x - wp.x, nextWp.z - wp.z) || 1;
      const slope = Math.min(1.5, Math.max(0.15, Math.abs(wp.y - nextWp.y) / dx * 2.5));
      const headTaper = t < 0.08 ? t / 0.08 : 1.0;
      const mouthBlend = t > 0.86 ? 1 - (t - 0.86) / 0.14 : 1.0;
      const yLift = 0.08 + 0.65 * mouthBlend * headTaper;
      const edgeFade =
        (t < 0.06 ? t / 0.06 : 1.0) *
        (stream.feedsInto === 'lake' && t > 0.88 ? Math.max(0, 1 - (t - 0.88) / 0.12) : 1.0);
      ribbonPts.push({ x: wp.x, y: wp.y + yLift, z: wp.z, hw: wp.halfWidth * (0.4 + 0.6 * headTaper), slope, edgeFade });
    }
    addRibbon(ribbonPts, 1, 0.0);
  }

  // 3. Terrain-Fitted Reservoir Embayment (conforms strictly inside canyon walls & stops cleanly behind dam wall)
  const resRows = 26; // along X from Muzlik Ko'li (-2430) up to curved upstream dam wall
  const resCols = 34; // across canyon Z [-shore .. +shore]
  const resBaseVert = vertCursor;
  const minResX = -2430;
  const resMeta: Array<{ tx: number; zRel: number }> = [];

  {
    const centerStopX = damReservoirUpstreamStopX(0, dam);

    const findCanyonShoreHalfSpan = (sampleX: number, tx: number): number => {
      let lo = 22;
      let hi = 175;
      for (let it = 0; it < 10; it++) {
        const mid = 0.5 * (lo + hi);
        const hPos = macroTerrainHeightAt(sampleX, dam.z + mid, scenario);
        const hNeg = macroTerrainHeightAt(sampleX, dam.z - mid, scenario);
        if (Math.max(hPos, hNeg) < lake.surfaceY + 0.6) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      // Taper tightly inside dam canyon walls near tx=1 so square reservoir corners never stick past flanks
      const canyonPinchCap = tx > 0.45 ? 168 - ((tx - 0.45) / 0.55) * 62 : 175;
      return Math.min(canyonPinchCap, 0.5 * (lo + hi) + 1.5);
    };

    for (let ix = 0; ix <= resRows; ix++) {
      const tx = ix / resRows;
      const refX = minResX + tx * (centerStopX - minResX);
      const rowHalfSpan = findCanyonShoreHalfSpan(refX, tx);
      for (let iz = 0; iz <= resCols; iz++) {
        const uz = (iz / resCols) * 2 - 1; // [-1..1]
        const zRel = uz * rowHalfSpan;
        const z = dam.z + zRel;
        const damStopX = damReservoirUpstreamStopX(zRel, dam);
        const x = minResX + tx * (damStopX - minResX);
        const damFaceMask = tx > 0.8 ? 1.0 : 0.0;
        const sideFeather = Math.max(
          0.04,
          Math.max(
            damFaceMask * (1.0 - Math.pow(Math.abs(uz), 6.0)),
            1.0 - Math.pow(Math.abs(uz), 3.6) * 0.96
          )
        );
        positions.push(x, lake.surfaceY + 0.12, z);
        waterInfos.push(0, sideFeather, 0);
        streamUvs.push(zRel, tx * 340);
        elevGroups.push(1.0);
        resMeta.push({ tx, zRel });
        vertCursor++;
      }
    }
    const stride = resCols + 1;
    for (let ix = 0; ix < resRows; ix++) {
      for (let iz = 0; iz < resCols; iz++) {
        const a = resBaseVert + ix * stride + iz;
        const b = resBaseVert + ix * stride + iz + 1;
        const c = resBaseVert + (ix + 1) * stride + iz + 1;
        const d = resBaseVert + (ix + 1) * stride + iz;
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  // 4. Continuous Tailrace Outflow & Upper Gorge River (emerges strictly inside bottom outlet portal walls)
  const upperStartVert = vertCursor;
  const upperCrossSteps = 6;
  const upperPts: Array<{ x: number; y: number; z: number; hw: number; slope: number; edgeFade?: number }> = [];
  const defaultTailStartX = dam.x + 12.0; // -2068m: strictly inside 18m concrete portal training walls
  const poolJoinX = -1940;
  const tailSteps = 22;
  for (let i = 0; i < tailSteps; i++) {
    const t = i / tailSteps;
    const x = defaultTailStartX + t * (poolJoinX - defaultTailStartX);
    const z = macroRiverCenterZ(x, scenario.id);
    const y = upperRiverSurfaceY(x);
    const poolSwell = Math.sin(t * Math.PI) * 5.2;
    const endHw = macroRiverHalfWidth(poolJoinX, scenario);
    // Start at hw=7.1m (7.1*1.05 = 7.45m < 9.0m portal inner half-width!)
    const hw = 7.1 + t * (endHw - 7.1) + poolSwell;
    const yNext = upperRiverSurfaceY(x + 25);
    const slope = Math.min(1.15, Math.max(0.24, ((y - yNext) / 25) * 4.5 + (1 - t) * 0.45));
    upperPts.push({
      x,
      y: y + 0.14,
      z,
      hw,
      slope,
      edgeFade: t < 0.08 ? 0.72 + (t / 0.08) * 0.28 : 1.0,
    });
  }

  const upperSteps = 68;
  for (let i = 0; i <= upperSteps; i++) {
    const t = i / upperSteps;
    const x = poolJoinX + t * (-480 - poolJoinX);
    const z = macroRiverCenterZ(x, scenario.id);
    const y = upperRiverSurfaceY(x);
    const hw = macroRiverHalfWidth(x, scenario);
    const yNext = upperRiverSurfaceY(x + 25);
    const slope = Math.min(1.15, Math.max(0.12, ((y - yNext) / 25) * 4.5));
    const endTaper = t > 0.82 ? Math.max(0, 1 - (t - 0.82) / 0.18) : 1.0;
    upperPts.push({
      x,
      y: y + 0.14 * endTaper,
      z,
      hw,
      slope,
      edgeFade: endTaper,
    });
  }
  addRibbon(upperPts, 2, 2.0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aWaterInfo', new THREE.Float32BufferAttribute(waterInfos, 3));
  geo.setAttribute('aStreamUv', new THREE.Float32BufferAttribute(streamUvs, 2));
  geo.setAttribute('aElevGroup', new THREE.Float32BufferAttribute(elevGroups, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    vertexShader: WATERSHED_WATER_VERTEX_SHADER,
    fragmentShader: WATERSHED_WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      time: { value: 0 },
      currentSpeed: { value: scenario.baseCurrentMps },
      uFloodRise: { value: 0 },
      uReservoirRise: { value: 0 },
      uSurgeFrontX: { value: 9999.0 },
      uReservoirWaveAmp: { value: 0.25 },
      sunDir: { value: sunDir.clone().normalize() },
      fogColor: { value: new THREE.Color(horizonHex) },
      fogDensity: { value: fogDensity },
      waterDeepCol: { value: new THREE.Color(...UNIFIED_WATER_PALETTE.deepRgb) },
      waterMidCol: { value: new THREE.Color(...UNIFIED_WATER_PALETTE.midRgb) },
      waterShallowCol: { value: new THREE.Color(...UNIFIED_WATER_PALETTE.shallowRgb) },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  const applyDamGeometryBounds = (
    upstreamWallXAt?: ((zRel: number) => number) | null,
    downstreamToeX?: number | null
  ) => {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const uvAttr = geo.attributes.aStreamUv as THREE.BufferAttribute;
    const stopSampler =
      upstreamWallXAt ?? ((zRel: number) => damReservoirUpstreamStopX(zRel, dam));

    for (let k = 0; k < resMeta.length; k++) {
      const { tx, zRel } = resMeta[k];
      const stopX = stopSampler(zRel);
      const x = minResX + tx * (stopX - minResX);
      posAttr.setX(resBaseVert + k, x);
    }

    // Align tailSteps points smoothly from active portal exit to poolJoinX and preserve continuous metric stream UVs
    const activeStartX = downstreamToeX ?? defaultTailStartX;
    const rowStride = upperCrossSteps + 1;
    let cumDist = 0;
    let prevX = activeStartX;
    let prevZ = macroRiverCenterZ(activeStartX, scenario.id);
    for (let i = 0; i < tailSteps; i++) {
      const t = i / tailSteps;
      const x = activeStartX + t * (poolJoinX - activeStartX);
      const z = macroRiverCenterZ(x, scenario.id);
      if (i > 0) {
        cumDist += Math.hypot(x - prevX, z - prevZ);
      }
      prevX = x;
      prevZ = z;
      const y = upperRiverSurfaceY(Math.max(-2078, x));
      const poolSwell = Math.sin(t * Math.PI) * 5.2;
      const endHw = macroRiverHalfWidth(poolJoinX, scenario);
      const hw = 7.1 + t * (endHw - 7.1) + poolSwell;
      for (let j = 0; j <= upperCrossSteps; j++) {
        const u = (j / upperCrossSteps) * 2 - 1;
        const metricCrossM = u * hw * 1.05;
        const vIdx = upperStartVert + i * rowStride + j;
        posAttr.setXYZ(vIdx, x, y + 0.14, z + metricCrossM);
        uvAttr.setXY(vIdx, metricCrossM, cumDist);
      }
    }
    for (let i = 0; i <= upperSteps; i++) {
      const t = i / upperSteps;
      const x = poolJoinX + t * (-480 - poolJoinX);
      const z = macroRiverCenterZ(x, scenario.id);
      cumDist += Math.hypot(x - prevX, z - prevZ);
      prevX = x;
      prevZ = z;
      const rowIdx = tailSteps + i;
      for (let j = 0; j <= upperCrossSteps; j++) {
        const vIdx = upperStartVert + rowIdx * rowStride + j;
        uvAttr.setY(vIdx, cumDist);
      }
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geo.computeBoundingSphere();
  };

  return {
    mesh,
    applyDamGeometryBounds,
    update: (
      elapsed: number,
      currentSpeed: number,
      floodRise = 0,
      reservoirRiseM = 0,
      surgeFrontX: number | null = null,
      reservoirWaveAmp = 0.25
    ) => {
      mat.uniforms.time.value = elapsed;
      mat.uniforms.currentSpeed.value = currentSpeed;
      mat.uniforms.uFloodRise.value = floodRise;
      mat.uniforms.uReservoirRise.value = reservoirRiseM;
      mat.uniforms.uSurgeFrontX.value = surgeFrontX ?? 9999.0;
      mat.uniforms.uReservoirWaveAmp.value = reservoirWaveAmp;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 2B. Lower Macro River Ribbon Geometry ([-215m .. +960m] through SAR into Estuary)
// ============================================================================
export function buildMacroRiverGeometry(): THREE.BufferGeometry {
  const segX = 180;
  const segZ = 76;
  const geo = new THREE.PlaneGeometry(2, 2, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i); // [-1..1]
    const uz = pos.getZ(i); // [-1..1]
    // Asymmetric stretch: connects seamlessly to Upper Gorge River at -520m and spans estuary past +1120m
    let x: number;
    if (ux < 0) {
      const a = Math.abs(ux);
      x = -520 * (0.28 * a + 0.72 * Math.pow(a, 1.45));
    } else {
      x = 1120 * (0.065 * ux + 0.935 * Math.pow(ux, 1.8));
    }
    const z = signedStretch(uz, 1080, 1.85);
    pos.setXYZ(i, x, 0, z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 3. Atmospheric Rayleigh/Mie Sky Dome (InteractiveLandscape + Spiri0 Sky)
// ============================================================================
const SKY_VERTEX_SHADER = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = `
  precision highp float;
  uniform vec3 sunDir;
  uniform vec3 fogColor;
  uniform vec3 zenithColor;
  uniform vec3 midSkyColor;
  uniform float cloudCover;
  uniform float cloudDarkness;
  uniform float time;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 L = normalize(sunDir);
    float up = clamp(dir.y, -0.2, 1.0);

    // Rayleigh atmospheric vertical gradient
    vec3 zenith = zenithColor;
    vec3 midSky = midSkyColor;
    vec3 horizon = fogColor;

    vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.26, max(0.0, up)));
    sky = mix(sky, zenith, smoothstep(0.22, 0.85, max(0.0, up)));

    // Below-horizon atmospheric reflection bounce
    if (up < 0.0) {
      sky = mix(horizon, horizon * 0.45, clamp(-up * 4.0, 0.0, 1.0));
    }

    // Mie solar forward scattering halo + crisp sun disc (attenuated by overcast/storm clouds)
    float sunVis = clamp(1.0 - cloudDarkness * 0.85, 0.12, 1.0);
    float sunDot = max(0.0, dot(dir, L));
    float mieGlow = pow(sunDot, 10.0) * 0.34 + pow(sunDot, 90.0) * 0.55;
    float sunDisc = smoothstep(0.9992, 0.99985, sunDot) * 2.2;
    sky += vec3(1.0, 0.91, 0.76) * (mieGlow + sunDisc) * sunVis * smoothstep(-0.08, 0.08, dir.y);

    // Subtle high-altitude cirrus or thick storm deck clouds above 3deg elevation
    if (dir.y > 0.03) {
      vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(time * 0.004, time * 0.0015);
      float cl = fbm(cloudUv);
      float lo = mix(0.58, 0.24, clamp(cloudCover, 0.0, 1.0));
      float cloudMask = smoothstep(lo, lo + 0.28, cl) * smoothstep(0.03, 0.22, dir.y) * clamp(cloudCover, 0.15, 0.96);
      vec3 brightCloud = mix(vec3(0.84, 0.91, 0.97), vec3(1.0, 0.90, 0.78), pow(sunDot, 3.0) * 0.65);
      vec3 darkCloud = mix(vec3(0.14, 0.17, 0.22), vec3(0.28, 0.33, 0.40), cl);
      vec3 cloudCol = mix(brightCloud, darkCloud, clamp(cloudDarkness, 0.0, 1.0));
      sky = mix(sky, cloudCol, cloudMask);
    }

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface AtmosphericSky {
  mesh: THREE.Mesh;
  setAtmosphere: (params: {
    sunDir: THREE.Vector3;
    horizonHex: number;
    zenithHex: number;
    midSkyHex: number;
    cloudCover: number;
    cloudDarkness: number;
  }) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function buildAtmosphericSkyDome(
  sunDir: THREE.Vector3,
  horizonHex: number
): AtmosphericSky {
  const geo = new THREE.SphereGeometry(26000, 48, 32);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    uniforms: {
      sunDir: { value: sunDir.clone().normalize() },
      fogColor: { value: new THREE.Color(horizonHex) },
      zenithColor: { value: new THREE.Color(0.07, 0.19, 0.37) },
      midSkyColor: { value: new THREE.Color(0.2, 0.42, 0.64) },
      cloudCover: { value: 0.42 },
      cloudDarkness: { value: 0.0 },
      time: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    setAtmosphere: ({ sunDir: nextSun, horizonHex: h, zenithHex: z, midSkyHex: m, cloudCover, cloudDarkness }) => {
      mat.uniforms.sunDir.value.copy(nextSun).normalize();
      mat.uniforms.fogColor.value.setHex(h);
      mat.uniforms.zenithColor.value.setHex(z);
      mat.uniforms.midSkyColor.value.setHex(m);
      mat.uniforms.cloudCover.value = cloudCover;
      mat.uniforms.cloudDarkness.value = cloudDarkness;
    },
    update: (elapsed: number) => {
      mat.uniforms.time.value = elapsed;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 4. Spectral Ocean System (Spiri0/Threejs-WebGPU-IFFT-Ocean inspired)
//    Multi-band directional ocean wave spectrum + Jacobian whitecap foam +
//    coastal bathymetry surf + Fresnel Rayleigh reflection + delta fusion
// ============================================================================
const OCEAN_VERTEX_SHADER = `
  uniform float time;
  uniform float windSpeed;
  uniform float confluenceX;
  uniform float confluenceZ;
  uniform float estuaryHalfW;
  uniform sampler2D depthMaskTex;
  uniform vec4 depthBounds; // minX, maxX, minZ, maxZ
  uniform sampler2D coastDepthTex;
  uniform vec4 coastBounds; // minX, maxX, minZ, maxZ

  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vFoam;
  varying float vBathymetryDepth;

  float sampleShoreDepth(vec2 xz) {
    vec2 uvFull = vec2(
      clamp((xz.x - depthBounds.x) / (depthBounds.y - depthBounds.x), 0.0, 1.0),
      clamp((xz.y - depthBounds.z) / (depthBounds.w - depthBounds.z), 0.0, 1.0)
    );
    float bedFull = mix(-42.0, 22.0, texture2D(depthMaskTex, uvFull).r);
    float dFull = max(0.0, -bedFull);

    // High-resolution bathymetry overlay for the east coast, estuary, and offshore islands
    float inCoastX = smoothstep(coastBounds.x, coastBounds.x + 140.0, xz.x) *
                     (1.0 - smoothstep(coastBounds.y - 180.0, coastBounds.y, xz.x));
    float inCoastZ = smoothstep(coastBounds.z, coastBounds.z + 220.0, xz.y) *
                     (1.0 - smoothstep(coastBounds.w - 220.0, coastBounds.w, xz.y));
    float coastW = inCoastX * inCoastZ;
    float d = dFull;
    if (coastW > 0.001) {
      vec2 uvCoast = vec2(
        clamp((xz.x - coastBounds.x) / (coastBounds.y - coastBounds.x), 0.0, 1.0),
        clamp((xz.y - coastBounds.z) / (coastBounds.w - coastBounds.z), 0.0, 1.0)
      );
      float bedCoast = mix(-42.0, 22.0, texture2D(coastDepthTex, uvCoast).r);
      d = mix(dFull, max(0.0, -bedCoast), coastW);
    }

    // Guarantee deep open sea beyond bathymetry outer bounds on all 4 sides
    float offShelf = max(
      max(
        smoothstep(depthBounds.y - 450.0, depthBounds.y, xz.x),
        smoothstep(depthBounds.x + 450.0, depthBounds.x, xz.x)
      ),
      max(
        smoothstep(depthBounds.w - 500.0, depthBounds.w, xz.y),
        smoothstep(depthBounds.z + 500.0, depthBounds.z, xz.y)
      )
    );
    return mix(d, 38.0, offShelf);
  }

  // Directional Gerstner / Fourier spectral wave octave
  void addWave(
    vec2 xz,
    vec2 dir,
    float wavelength,
    float amp,
    float steepness,
    float speedScale,
    inout vec3 disp,
    inout vec3 tangent,
    inout vec3 binormal,
    inout float jacobian
  ) {
    float k = 6.2831853 / wavelength;
    float c = sqrt(9.81 / k) * speedScale;
    vec2 d = normalize(dir);
    float f = k * (dot(d, xz) - c * time);
    float sinF = sin(f);
    float cosF = cos(f);

    float q = steepness;
    disp.x += d.x * (q * amp) * cosF;
    disp.z += d.y * (q * amp) * cosF;
    disp.y += amp * sinF;

    float wa = k * amp;
    tangent += vec3(-q * d.x * d.y * wa * sinF, d.y * wa * cosF, -q * d.y * d.y * wa * sinF);
    binormal += vec3(-q * d.x * d.x * wa * sinF, d.x * wa * cosF, -q * d.x * d.y * wa * sinF);
    jacobian -= q * wa * sinF;
  }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float depth = sampleShoreDepth(wp.xz);
    vBathymetryDepth = depth;

    // Calm waves strictly inside the east river mouth corridor; full ocean swells 360° around the island
    float mouthMaskVert = (1.0 - smoothstep(estuaryHalfW * 0.45, estuaryHalfW * 1.35, abs(wp.z - confluenceZ))) *
                          smoothstep(-700.0, -350.0, wp.x);
    float inRiverMouth = mouthMaskVert * (1.0 - smoothstep(confluenceX - 25.0, confluenceX + 360.0, wp.x));
    float shallowDamp = smoothstep(0.15, 6.0, depth);
    float vertexWaveFade = 1.0 - smoothstep(4200.0, 12000.0, length(wp.xz - cameraPosition.xz));
    float ampScale = shallowDamp * vertexWaveFade * (0.65 + clamp(windSpeed / 8.0, 0.0, 1.2) * 0.5) * (1.0 - inRiverMouth * 0.78);

    vec3 disp = vec3(0.0);
    vec3 tangent = vec3(0.0, 0.0, 1.0);
    vec3 binormal = vec3(1.0, 0.0, 0.0);
    float jacobian = 1.0;

    // Vertex shader handles long smooth swells (>= 54m wavelength) -> zero grid aliasing
    addWave(wp.xz, vec2(-0.92, 0.39), 172.0, 1.55 * ampScale, 0.38, 1.0, disp, tangent, binormal, jacobian);
    addWave(wp.xz, vec2(-0.84, -0.54), 108.0, 0.98 * ampScale, 0.34, 1.04, disp, tangent, binormal, jacobian);
    addWave(wp.xz, vec2(-0.55, 0.83), 72.0, 0.56 * ampScale, 0.30, 1.08, disp, tangent, binormal, jacobian);
    addWave(wp.xz, vec2(-0.96, -0.22), 54.0, 0.34 * ampScale, 0.26, 1.12, disp, tangent, binormal, jacobian);

    wp.xyz += disp;
    vWorldPos = wp.xyz;
    vWaveNormal = normalize(cross(tangent, binormal));
    vFoam = clamp((1.0 - jacobian) * 0.9, 0.0, 1.0);

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = `
  precision highp float;

  uniform float time;
  uniform float windSpeed;
  uniform float sunGlare;
  uniform float confluenceX;
  uniform float confluenceZ;
  uniform float estuaryHalfW;
  uniform vec3 sunDir;
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform sampler2D depthMaskTex;
  uniform vec4 depthBounds;
  uniform sampler2D coastDepthTex;
  uniform vec4 coastBounds;

  varying vec3 vWorldPos;
  varying vec3 vWaveNormal;
  varying float vFoam;
  varying float vBathymetryDepth;

  float sampleShoreDepthFrag(vec2 xz) {
    vec2 uvFull = vec2(
      clamp((xz.x - depthBounds.x) / (depthBounds.y - depthBounds.x), 0.0, 1.0),
      clamp((xz.y - depthBounds.z) / (depthBounds.w - depthBounds.z), 0.0, 1.0)
    );
    float bedFull = mix(-42.0, 22.0, texture2D(depthMaskTex, uvFull).r);
    float dFull = max(0.0, -bedFull);

    float inCoastX = smoothstep(coastBounds.x, coastBounds.x + 140.0, xz.x) *
                     (1.0 - smoothstep(coastBounds.y - 180.0, coastBounds.y, xz.x));
    float inCoastZ = smoothstep(coastBounds.z, coastBounds.z + 220.0, xz.y) *
                     (1.0 - smoothstep(coastBounds.w - 220.0, coastBounds.w, xz.y));
    float coastW = inCoastX * inCoastZ;
    float d = dFull;
    if (coastW > 0.001) {
      vec2 uvCoast = vec2(
        clamp((xz.x - coastBounds.x) / (coastBounds.y - coastBounds.x), 0.0, 1.0),
        clamp((xz.y - coastBounds.z) / (coastBounds.w - coastBounds.z), 0.0, 1.0)
      );
      float bedCoast = mix(-42.0, 22.0, texture2D(coastDepthTex, uvCoast).r);
      d = mix(dFull, max(0.0, -bedCoast), coastW);
    }

    float offShelf = max(
      max(
        smoothstep(depthBounds.y - 450.0, depthBounds.y, xz.x),
        smoothstep(depthBounds.x + 450.0, depthBounds.x, xz.x)
      ),
      max(
        smoothstep(depthBounds.w - 500.0, depthBounds.w, xz.y),
        smoothstep(depthBounds.z + 500.0, depthBounds.z, xz.y)
      )
    );
    return mix(d, 38.0, offShelf);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void addPixelWaveSlope(
    vec2 xz,
    vec2 dir,
    float wavelength,
    float amp,
    float speedScale,
    inout vec2 slopeSum
  ) {
    float k = 6.2831853 / wavelength;
    float c = sqrt(9.81 / k) * speedScale;
    vec2 d = normalize(dir);
    float f = k * (dot(d, xz) - c * time);
    float slope = k * amp * cos(f);
    slopeSum += d * slope;
  }

  vec3 sampleSky(vec3 R, vec3 L) {
    float up = clamp(R.y, 0.0, 1.0);
    vec3 horizon = fogColor;
    vec3 midSky = vec3(0.20, 0.42, 0.64);
    vec3 zenith = vec3(0.07, 0.19, 0.37);
    vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.28, up));
    sky = mix(sky, zenith, smoothstep(0.25, 0.85, up));
    float s = max(0.0, dot(normalize(R), L));
    sky += vec3(1.0, 0.90, 0.74) * pow(s, 14.0) * 0.25;
    return sky;
  }

  void main() {
    float shoreDepth = sampleShoreDepthFrag(vWorldPos.xz);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(sunDir);
    float viewDist = length(cameraPosition - vWorldPos);

    float detailFade = 1.0 / (1.0 + viewDist * 0.0014);
    float chopScale = (0.55 + clamp(windSpeed / 10.0, 0.0, 1.0) * 0.55) * detailFade;
    vec2 pxSlope = vec2(0.0);
    vec2 p = vWorldPos.xz;
    addPixelWaveSlope(p, vec2(-0.78, 0.62), 34.0, 0.22 * chopScale, 1.05, pxSlope);
    addPixelWaveSlope(p, vec2(-0.91, -0.41), 21.0, 0.14 * chopScale, 1.12, pxSlope);
    addPixelWaveSlope(p, vec2(-0.34, -0.94), 12.5, 0.085 * chopScale, 1.2, pxSlope);
    addPixelWaveSlope(p, vec2(0.52, -0.85), 7.2, 0.048 * chopScale, 1.28, pxSlope);
    addPixelWaveSlope(p, vec2(-0.68, 0.73), 3.8, 0.025 * chopScale, 1.35, pxSlope);

    vec3 N = normalize(vec3(vWaveNormal.x - pxSlope.x, 1.0, vWaveNormal.z - pxSlope.y));

    vec3 R = reflect(-V, N);
    float fresnel = mix(0.04, 0.96, pow(1.0 - max(0.0, dot(N, V)), 4.6));

    vec3 abyssCol = vec3(0.012, 0.064, 0.112);
    vec3 midCol = vec3(0.022, 0.108, 0.158);
    vec3 shallowCol = vec3(0.036, 0.152, 0.198);
    float dNorm = smoothstep(0.4, 18.0, shoreDepth);
    vec3 waterBody = mix(shallowCol, midCol, smoothstep(0.0, 0.45, dNorm));
    waterBody = mix(waterBody, abyssCol, smoothstep(0.35, 1.0, dNorm));

    float sss = pow(max(0.0, dot(V, -L + N * 0.45)), 3.0) * max(0.0, vWorldPos.y * 0.35 + 0.18);
    waterBody += vec3(0.012, 0.075, 0.110) * clamp(sss, 0.0, 0.35);

    vec3 skyRefl = sampleSky(R, L);
    vec3 spec = vec3(1.0, 0.94, 0.80) * (
      pow(max(0.0, dot(R, L)), 360.0) * (1.5 + sunGlare * 1.9) +
      pow(max(0.0, dot(R, L)), 42.0) * (0.06 + sunGlare * 0.10)
    );

    vec3 color = mix(waterBody, skyRefl, fresnel * 0.80) + spec;

    float foamGrain = noise(vWorldPos.xz * 0.28 - vec2(time * 0.35, 0.0));
    float crestWhitecaps = smoothstep(0.42, 0.86, vFoam + foamGrain * 0.24) * 0.52;

    float surfPhase = shoreDepth * 2.4 + time * 1.9 + foamGrain * 2.0;
    float surfWave = pow(0.5 + 0.5 * sin(surfPhase), 2.0);
    // Gate river-mouth suppression to the east estuary so west ocean behind the mountains renders 100% intact
    float mouthMask = (1.0 - smoothstep(estuaryHalfW * 0.4, estuaryHalfW * 1.1, abs(vWorldPos.z - confluenceZ))) *
                      smoothstep(-700.0, -350.0, vWorldPos.x);
    float surfSuppress = mix(1.0, smoothstep(confluenceX - 20.0, confluenceX + 260.0, vWorldPos.x), mouthMask);
    float shoreSurf =
      (1.0 - smoothstep(0.18, 3.2, shoreDepth)) *
      smoothstep(0.02, 0.35, shoreDepth) *
      (0.35 + 0.65 * surfWave) *
      surfSuppress;

    float totalFoam = clamp(crestWhitecaps + shoreSurf * 0.65, 0.0, 0.80);
    color = mix(color, vec3(0.84, 0.91, 0.96), totalFoam);

    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * viewDist * viewDist);
    float horizonBlend = smoothstep(16000.0, 25000.0, length(vWorldPos.xz - vec2(-2200.0, 0.0)));
    color = mix(color, fogColor, clamp(max(fogFactor, horizonBlend * 0.88), 0.0, 1.0));

    // Natural 360-degree coastline alpha fade (cleanly vanishes on dry land where shoreDepth <= 0.02)
    float shoreFade = smoothstep(0.02, 0.35, shoreDepth);
    // Smooth estuary water handoff inside the east river mouth matching river mesh fadeout
    float estuaryHandoff = mix(1.0, smoothstep(confluenceX - 180.0, confluenceX + 80.0, vWorldPos.x), mouthMask);
    float finalAlpha = shoreFade * estuaryHandoff * mix(0.98, 1.0, horizonBlend);
    if (finalAlpha < 0.01) discard;
    gl_FragColor = vec4(color, finalAlpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface SpectralOcean {
  mesh: THREE.Mesh;
  update: (elapsed: number, windSpeedMps: number, sunGlare: number, surgeLevelM?: number) => void;
  dispose: () => void;
}

function bakeTerrainDepthTexture(
  scenario: ScenarioDefinition,
  res: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): THREE.DataTexture {
  const data = new Uint8Array(res * res * 4);
  for (let iy = 0; iy < res; iy++) {
    const z = minZ + (iy / (res - 1)) * (maxZ - minZ);
    const rowOff = iy * res;
    for (let ix = 0; ix < res; ix++) {
      const x = minX + (ix / (res - 1)) * (maxX - minX);
      const y = sampleMacroTerrainMeshY(x, z, scenario).y;
      const norm = Math.max(0, Math.min(1, (y + 42) / 64));
      const byte = Math.round(norm * 255);
      const idx = (rowOff + ix) * 4;
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function buildSpectralOceanSystem(
  scenario: ScenarioDefinition,
  sunDir: THREE.Vector3,
  horizonHex: number,
  fogDensity: number
): SpectralOcean {
  const confluence = getRiverConfluencePoint(scenario);

  // 1. Bake dual bathymetry textures directly from the cached macro terrain mesh (exact 1:1 shoreline alignment)
  const minBX = -9600;
  const maxBX = 4000;
  const minBZ = -10500;
  const maxBZ = 10500;
  const depthMaskTex = bakeTerrainDepthTexture(scenario, 512, minBX, maxBX, minBZ, maxBZ);

  const minCX = 60;
  const maxCX = 3200;
  const minCZ = -2800;
  const maxCZ = 2800;
  const coastDepthTex = bakeTerrainDepthTexture(scenario, 512, minCX, maxCX, minCZ, maxCZ);

  // 2. Seamless 360-degree elliptical-grid ocean disc centered at (-2200, 0) reaching horizon (radius 25900m)
  //    Zero pole singularity, dense rings around the island & offshore islands, zero rectangular cutoffs!
  const oceanCenterX = -2200;
  const oceanCenterZ = 0;
  const oceanRadius = 25900;
  const seg = 192;
  const geo = new THREE.PlaneGeometry(2, 2, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i); // [-1..1]
    const v = pos.getZ(i); // [-1..1]
    // Elliptical grid mapping: maps square cleanly onto unit disc without center pinch
    const dx = u * Math.sqrt(Math.max(0, 1 - v * v * 0.5));
    const dz = v * Math.sqrt(Math.max(0, 1 - u * u * 0.5));
    const r = Math.hypot(dx, dz);
    if (r > 1e-6) {
      // Non-linear radial stretch concentrates triangle resolution across the 360° island coast (r ~ 0..9500m)
      // while extending outer rings cleanly to the sky dome horizon (25900m)
      const stretchedR = oceanRadius * (0.28 * r + 0.72 * Math.pow(r, 2.15));
      const scale = stretchedR / r;
      pos.setXYZ(i, oceanCenterX + dx * scale, -0.02, oceanCenterZ + dz * scale);
    } else {
      pos.setXYZ(i, oceanCenterX, -0.02, oceanCenterZ);
    }
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    uniforms: {
      time: { value: 0 },
      windSpeed: { value: 3.5 },
      sunGlare: { value: 0.25 },
      confluenceX: { value: confluence.coastX },
      confluenceZ: { value: confluence.z },
      estuaryHalfW: { value: confluence.estuaryHalfWidthM },
      sunDir: { value: sunDir.clone().normalize() },
      fogColor: { value: new THREE.Color(horizonHex) },
      fogDensity: { value: fogDensity },
      depthMaskTex: { value: depthMaskTex },
      depthBounds: { value: new THREE.Vector4(minBX, maxBX, minBZ, maxBZ) },
      coastDepthTex: { value: coastDepthTex },
      coastBounds: { value: new THREE.Vector4(minCX, maxCX, minCZ, maxCZ) },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;

  return {
    mesh,
    update: (elapsed: number, windSpeedMps: number, sunGlare: number, surgeLevelM = 0) => {
      mat.uniforms.time.value = elapsed;
      mat.uniforms.windSpeed.value = windSpeedMps;
      mat.uniforms.sunGlare.value = sunGlare;
      mesh.position.y = surgeLevelM;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      depthMaskTex.dispose();
      coastDepthTex.dispose();
    },
  };
}

// Helper for coastline debug/map markers
export function getOceanCoastSampleX(scenario: ScenarioDefinition): number {
  return macroCoastlineX(macroRiverCenterZ(760, scenario.id), scenario.id);
}

export function getRiverWidthAt(scenario: ScenarioDefinition, x: number): number {
  return macroRiverHalfWidth(x, scenario);
}
