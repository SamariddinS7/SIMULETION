import * as THREE from 'three';
import { createCanyonRockTextures } from './materials';

export interface CanyonTerrainSystem {
  mesh: THREE.Mesh;
  getHeightAt: (x: number, z: number) => number;
  dispose: () => void;
}

/**
 * Analytical height function of the canyon, reservoir basin, and river gorge.
 * Modeled accurately after the reference photo:
 * - Dam at z = 0, x in [-75, 75]
 * - Upstream reservoir for z < 0: broadens into wide turquoise lake
 * - Upstream tributary for z < -300: narrows into steep mountain waterfall creek
 * - Downstream gorge for z > 0: deep rocky canyon with narrow riverbed
 */
export function getCanyonElevation(x: number, z: number): number {
  const absX = Math.abs(x);
  
  // 1. Channel / Valley floor width profile w(z)
  // At dam (z between -15 and 20): wide floor 48m so dam face is clean
  // Downstream (z > 20): narrows to 26m for river gorge with steep rocky cliffs
  // Upstream (z < -15): widens to 88m for expansive reservoir lake
  let halfFloorWidth = 48.0;
  if (z > 20) {
    const gorgeT = Math.min(1.0, (z - 20) / 40.0);
    halfFloorWidth = 48.0 - gorgeT * 22.0 + Math.sin(z * 0.05) * 3.0; // Narrows to ~26m
  } else if (z < -15) {
    const lakeT = Math.min(1.0, (-z - 15) / 90.0);
    halfFloorWidth = 48.0 + lakeT * 42.0; // Widens to ~90m
    if (z < -310) {
      const creekT = Math.min(1.0, (-z - 310) / 90.0);
      halfFloorWidth = Math.max(14.0, 90.0 - creekT * 72.0); // Narrows into upstream waterfall creek
    }
  }

  // 2. Base Bedrock Elevation along the river path Y_floor(z)
  let floorY = 12.0; // Tailrace bedrock at dam toe
  if (z < -15) {
    // Reservoir bottom settles deep around y = 6 to 10
    floorY = 8.0 + Math.sin(z * 0.02) * 2.0;
    if (z < -280) {
      // Rapid ascent for upstream mountain waterfall
      const climb = (-z - 280) * 0.45;
      floorY += climb;
    }
  } else {
    // Downstream river slopes gently downwards from y = 12 to y = 8
    floorY = 12.0 - (z / 350.0) * 4.0;
  }

  // 3. Canyon Wall Steepness and Mountain Slopes
  let elevation = floorY;
  const distFromCenter = absX - halfFloorWidth;

  if (distFromCenter > 0) {
    // Steep rocky cliff section (first 50 meters of distance)
    const cliffDist = Math.min(50.0, distFromCenter);
    const cliffSlope = Math.pow(cliffDist / 50.0, 0.85) * 68.0;
    
    // Mountain ridges extending beyond cliffs
    const mountainDist = Math.max(0, distFromCenter - 50.0);
    const mountainSlope = Math.pow(mountainDist, 0.72) * 5.2;

    elevation += cliffSlope + mountainSlope;

    // Asymmetric ridge on the right side (+X has a prominent craggy bluff near dam)
    if (x > 0 && z > -40 && z < 60) {
      const bluffProminence = Math.exp(-Math.pow((x - 85) / 35, 2) - Math.pow(z / 45, 2)) * 18.0;
      elevation += bluffProminence;
    }
    // Left side rocky outcropping overlooking dam
    if (x < 0 && z > -35 && z < 45) {
      const leftProminence = Math.exp(-Math.pow((x + 85) / 35, 2) - Math.pow(z / 40, 2)) * 16.0;
      elevation += leftProminence;
    }
  }

  // 4. Procedural Geological Strata & Craggy Cliff Ridges
  // Large scale mountain undulations
  const n1 = Math.sin(x * 0.025 + z * 0.015) * Math.cos(z * 0.03 - x * 0.012) * 5.0;
  // Natural diagonal rock strata fissures
  const strata = Math.sin(x * 0.045 + z * 0.035 + elevation * 0.08) * 1.8;
  // High frequency granite crag micro-relief
  const n2 = Math.sin(x * 0.08) * Math.cos(z * 0.09) * 1.2;

  // Dampen noise inside the smooth water channel
  const channelDamp = Math.min(1.0, Math.max(0.0, distFromCenter / 18.0));
  elevation += (n1 + strata + n2) * channelDamp;

  return elevation;
}

/**
 * Builds the 3D canyon terrain geometry, applies stratified rock & grass shaders/materials,
 * and sets up vertex colors to blend natural green alpine turf on upper slopes
 * with rugged rock strata along the steep gorge cliffs.
 */
export function buildCanyonTerrain(): CanyonTerrainSystem {
  const widthM = 460.0;
  const lengthM = 720.0;
  const segsX = 180;
  const segsZ = 240;

  const geo = new THREE.PlaneGeometry(widthM, lengthM, segsX, segsZ);
  geo.rotateX(-Math.PI * 0.5); // Orient horizontally in X-Z

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  // Rock & grass color palettes matching the reference photo
  const cliffRockColor = new THREE.Color(0x786755); // warm brown cliff
  const slateRockColor = new THREE.Color(0x565c63); // dark gray basalt
  const ledgeTurfColor = new THREE.Color(0x527a29); // rich alpine green grass
  const forestGreenColor = new THREE.Color(0x355e1e); // deep pine green
  const shorelineWetColor = new THREE.Color(0x3c3833); // dark wet rock

  const tempCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getCanyonElevation(x, z);
    pos.setY(i, y);

    // Calculate slope / steepness from neighbors for biome texturing
    const dx = getCanyonElevation(x + 2.0, z) - getCanyonElevation(x - 2.0, z);
    const dz = getCanyonElevation(x, z + 2.0) - getCanyonElevation(x, z - 2.0);
    const slope = Math.sqrt(dx * dx + dz * dz) / 4.0; // tangent of slope angle

    // Shoreline wetness
    const isShore = Math.abs(y - 68.0) < 4.0 || Math.abs(y - 14.0) < 3.0;

    if (isShore && slope < 1.2) {
      tempCol.copy(shorelineWetColor);
    } else if (slope > 1.35) {
      // Very steep vertical cliffs: exposed bedrock strata
      const strataMod = (Math.sin(y * 0.45) + 1.0) * 0.5;
      tempCol.lerpColors(slateRockColor, cliffRockColor, strataMod);
    } else if (slope > 0.75) {
      // Moderate slopes: mixture of rock and patchy alpine shrubs
      const blend = (slope - 0.75) / 0.6;
      tempCol.lerpColors(ledgeTurfColor, cliffRockColor, blend);
    } else {
      // Gentle terraces and upper mountain slopes: lush green alpine foliage
      const heightBlend = Math.min(1.0, y / 140.0);
      tempCol.lerpColors(ledgeTurfColor, forestGreenColor, heightBlend * 0.7);
    }

    colors[i * 3] = tempCol.r;
    colors[i * 3 + 1] = tempCol.g;
    colors[i * 3 + 2] = tempCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const { map, roughnessMap, bumpMap } = createCanyonRockTextures();
  map.repeat.set(16, 24);
  roughnessMap.repeat.set(16, 24);
  bumpMap.repeat.set(16, 24);

  const mat = new THREE.MeshStandardMaterial({
    map,
    roughnessMap,
    bumpMap,
    bumpScale: 1.2,
    roughness: 0.88,
    metalness: 0.04,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'CanyonTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  return {
    mesh,
    getHeightAt: getCanyonElevation,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
