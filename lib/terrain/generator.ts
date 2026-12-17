import {
  clamp,
  clamp01,
  createMulberry32,
  lerp,
  SeededNoise2D,
  smoothstep,
} from './noise';
import {
  CrossSectionSample,
  QUALITY_SPECS,
  RiverPoint,
  TerrainData,
  TerrainParams,
  TerrainStats,
} from './types';

const sq = (v: number) => v * v;

/**
 * Analytical coastline Z coordinate (meters) along X in [-5000..+5000].
 * Front edge (+Z) meets the ocean with gentle coves and a central estuary bay.
 */
export function coastlineZAt(x: number, noise: SeededNoise2D): number {
  const cove = noise.simplex(x * 0.00045, 4.2) * 145 + noise.simplex(x * 0.0014, -2.1) * 55;
  const bayDip = 185 * Math.exp(-sq(x - 100) / sq(380));
  return 2020 + cove - bayDip;
}

/**
 * Analytical central valley path X(z) curving gently from the back pass (-3000m)
 * down to the river mouth at the southern coast (+2050m).
 */
export function centralValleyX(z: number, noise: SeededNoise2D): number {
  const meander =
    190 * Math.sin(z * 0.00072 + 0.35) +
    75 * Math.cos(z * 0.0018 - 0.8) +
    noise.simplex(0.15, z * 0.00045) * 110;
  // Bias river mouth slightly right of center (+80m) matching reference image
  const mouthBias = lerp(-140, 95, smoothstep(-2800, 2100, z));
  return mouthBias + meander * smoothstep(-2700, 1400, z);
}

/**
 * Computes raw pre-erosion elevation (meters) for any (x, z) in [-5000..5000] x [-3000..3000],
 * sculpted to match the two-peak + deep-central-valley + foothill + coastal ocean reference.
 */
function computeBaseElevationAt(
  x: number,
  z: number,
  params: TerrainParams,
  noise: SeededNoise2D
): { elev: number; glacierPotential: number } {
  const heightScale = params.mountainHeightScale;
  const targetMax = params.maxElevationM * heightScale;

  // 1. Domain-warped coordinate frame for organic ridges & spurs
  const warpX = noise.simplex(x * 0.00024 + 1.3, z * 0.00024 - 2.1) * 460;
  const warpZ = noise.simplex(x * 0.00024 - 4.7, z * 0.00024 + 3.4) * 420;
  const wx = x + warpX;
  const wz = z + warpZ;

  // Multi-scale ridge & FBM signals
  const ridgedMacro = noise.warpedRidged(wx * 0.00038, wz * 0.00038, 0.38, 6);
  const ridgedFine = noise.ridged(wx * 0.00125 + 7.2, wz * 0.00125 - 4.1, 4);
  const fbmBroad = noise.fbm(x * 0.00022, z * 0.00022, 4);
  const fbmDetail = noise.fbm(x * 0.0018, z * 0.0018, 3);

  // 2. Central Valley U/V trough separating the two massive peaks
  const vX = centralValleyX(z, noise);
  const distFromValley = Math.abs(x - vX);
  // Valley widens slightly toward the front foothills
  const valleyHalfW = lerp(560, 1040, smoothstep(-2600, 1900, z));
  const valleyWall = smoothstep(55, valleyHalfW, distFromValley);
  // River channel incision inside the valley floor
  const innerGorgeT = 1 - smoothstep(36, 175, distFromValley);

  // 3. Left Peak Massif (broad, snow-plateau & cirque ~ 0.86 * targetMax)
  const lx = (x + 2050 + warpX * 0.35) / 1620;
  const lz = (z + 480 + warpZ * 0.35) / 1420;
  const leftDistSq = lx * lx + lz * lz;
  const leftPeakEnv = Math.exp(-leftDistSq * 0.88);
  // Broad front-left glacial cirque bowl
  const leftCirque = Math.exp(
    -(sq((x + 1850) / 840) + sq((z + 80) / 740))
  );
  // Radiating front-left spur ridges
  const leftSpurs =
    Math.exp(-(sq((x + 2900) / 1480) + sq((z - 480) / 1240))) * 0.44 +
    Math.exp(-(sq((x + 2150) / 1280) + sq((z + 1780) / 1180))) * 0.52;

  // 4. Right Peak Massif (dominant sharp alpine summit ~ 1.00 * targetMax = 4,320m)
  const rx = (x - 1980 + warpX * 0.32) / 1580;
  const rz = (z + 560 + warpZ * 0.32) / 1420;
  const rightDistSq = rx * rx + rz * rz;
  const rightPeakEnv = Math.exp(-rightDistSq * 0.84);
  // Secondary sub-peak crest & front-right radiating ridges
  const rightCrest = Math.exp(
    -(sq((x - 2520) / 1180) + sq((z + 180) / 1060))
  );
  const rightSpurs =
    Math.exp(-(sq((x - 3050) / 1460) + sq((z - 520) / 1240))) * 0.46 +
    Math.exp(-(sq((x - 1820) / 1260) + sq((z + 1840) / 1220))) * 0.50;

  // Back ridge range behind the two main peaks
  const backRange =
    Math.exp(-sq((z + 2450) / 960)) * (0.38 + 0.34 * ridgedMacro) * valleyWall;

  // Combine massif envelopes with sculptural ridged multifractal structure (avoiding needle spikes)
  const leftMassifHeight =
    targetMax *
    1.03 *
    (leftPeakEnv * (0.70 + 0.36 * ridgedMacro + 0.07 * ridgedFine) +
      leftSpurs * (0.46 + 0.44 * ridgedMacro)) -
    leftCirque * targetMax * 0.03;

  const rightMassifHeight =
    targetMax *
    1.015 *
    (rightPeakEnv * (0.68 + 0.38 * ridgedMacro + 0.08 * ridgedFine) +
      rightCrest * (0.24 + 0.26 * ridgedFine) +
      rightSpurs * (0.45 + 0.46 * ridgedMacro));

  let mountainElev = Math.max(leftMassifHeight, rightMassifHeight, backRange * targetMax * 0.72);

  // Carve the deep central glacial valley through the combined massif
  const valleyPassFloor =
    lerp(1380 * heightScale, 32, smoothstep(-2900, 1650, z)) +
    fbmBroad * 95 * smoothstep(1400, -2400, z);
  mountainElev = lerp(valleyPassFloor, mountainElev, valleyWall);

  // 5. Rolling green foothills & smaller side valleys in front (z in [+350..+1900])
  const foothillMask = smoothstep(-200, 1150, z) * (1 - smoothstep(1550, 2120, z));
  const foothillH =
    (115 + 310 * ridgedMacro + 145 * fbmBroad + 55 * ridgedFine) *
    foothillMask *
    (0.35 + 0.65 * valleyWall);

  let elev = Math.max(mountainElev, valleyPassFloor * 0.85 + foothillH);

  // Gentle side-edge natural taper on far east/west edges (|x| > 4200) so borders feel natural
  const sideTaper = 1 - 0.30 * smoothstep(3950, 5000, Math.abs(x));
  elev *= sideTaper;

  // Back border pass slope (gentle taper only on flanks, keeping high headwater pass)
  const backTaper = 1 - 0.16 * smoothstep(-2550, -3000, z) * valleyWall;
  elev *= backTaper;

  // Subtle surface micro-topography
  elev += (fbmDetail - 0.5) * 42 * smoothstep(200, 1900, elev);

  // 6. Inner river channel carving down the central valley to sea level
  const riverMouthZ = coastlineZAt(vX, noise);
  if (z < riverMouthZ + 220) {
    const channelProfile =
      lerp(1160 * heightScale, 1.5, smoothstep(-2850, riverMouthZ - 80, z)) -
      lerp(0, 6.5, smoothstep(riverMouthZ - 420, riverMouthZ + 120, z));
    const carveWeight = innerGorgeT * (1 - smoothstep(riverMouthZ - 40, riverMouthZ + 220, z));
    elev = lerp(elev, Math.min(elev, channelProfile), carveWeight * 0.92);
  }

  // 7. Coastal sandy beach + continental shelf into surrounding Ocean (+Z)
  const coastZ = coastlineZAt(x, noise);
  const coastalBand = smoothstep(coastZ - 260, coastZ + 480, z);
  const beachElevation =
    lerp(28, 0.2, smoothstep(coastZ - 260, coastZ, z)) +
    (fbmDetail - 0.5) * 3.5 * (1 - smoothstep(coastZ - 120, coastZ + 40, z));
  const seabedElevation =
    -2.2 -
    44 * smoothstep(coastZ + 20, coastZ + 960, z) -
    4.5 * ridgedFine * smoothstep(coastZ + 30, coastZ + 600, z);

  // River mouth estuary notch cuts cleanly into beach
  const estuaryCut =
    Math.exp(-sq(x - vX) / sq(95)) *
    smoothstep(coastZ - 220, coastZ + 40, z) *
    (1 - smoothstep(coastZ + 80, coastZ + 360, z));
  const targetCoastY =
    z <= coastZ
      ? beachElevation - estuaryCut * 6.0
      : lerp(beachElevation, seabedElevation, smoothstep(coastZ, coastZ + 140, z));

  elev = lerp(elev, targetCoastY, coastalBand);

  // Glacier formation potential in sheltered upper cirques & saddles
  const glacierPotential = clamp01(
    Math.max(
      leftCirque * 0.95,
      Math.exp(-(sq((x - 1650) / 760) + sq((z + 180) / 680))) * 0.92,
      Math.exp(-(sq((x - 1960) / 560) + sq((z + 620) / 520))) * 0.85
    )
  );

  return { elev, glacierPotential };
}

/**
 * Thermal erosion pass: relaxes slopes steeper than talus threshold (~41 deg)
 * producing natural rocky scree aprons and crisp alpine ridge crests.
 */
function applyThermalErosion(
  elev: Float32Array,
  cols: number,
  rows: number,
  cellW: number,
  cellD: number,
  iterations: number,
  intensity: number
) {
  if (iterations <= 0 || intensity <= 0.01) return;
  const avgCell = (cellW + cellD) * 0.5;
  const talus = Math.tan((40 * Math.PI) / 180) * avgCell;
  const rate = 0.28 * intensity;
  const delta = new Float32Array(elev.length);

  for (let iter = 0; iter < iterations; iter++) {
    delta.fill(0);
    for (let r = 1; r < rows - 1; r++) {
      const rowOff = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const idx = rowOff + c;
        const h = elev[idx];
        if (h <= 2) continue;

        const nIdx = [idx - 1, idx + 1, idx - cols, idx + cols];
        let maxDiff = 0;
        let totalExcess = 0;
        const diffs = [0, 0, 0, 0];

        for (let k = 0; k < 4; k++) {
          const d = h - elev[nIdx[k]];
          if (d > talus) {
            const ex = d - talus;
            diffs[k] = ex;
            totalExcess += ex;
            if (d > maxDiff) maxDiff = d;
          }
        }

        if (totalExcess > 0) {
          const amount = rate * (maxDiff - talus);
          delta[idx] -= amount;
          for (let k = 0; k < 4; k++) {
            if (diffs[k] > 0) {
              delta[nIdx[k]] += amount * (diffs[k] / totalExcess);
            }
          }
        }
      }
    }
    for (let i = 0; i < elev.length; i++) {
      elev[i] += delta[i];
    }
  }
}

/**
 * Fast particle-based hydraulic erosion approximation creating natural gullies,
 * branching ravines, and alluvial fans on mountain flanks.
 */
function applyHydraulicErosion(
  elev: Float32Array,
  cols: number,
  rows: number,
  dropCount: number,
  intensity: number,
  seed: number
) {
  if (dropCount <= 0 || intensity <= 0.01) return;
  const rng = createMulberry32(seed + 9173);
  const inertia = 0.18;
  const sedimentCapacityFactor = 4.2 * (0.4 + intensity * 0.8);
  const minSedimentCapacity = 0.01;
  const erodeSpeed = 0.28 * intensity;
  const depositSpeed = 0.28 * intensity;
  const evaporateSpeed = 0.025;
  const gravity = 4.0;
  const maxSteps = 44;

  for (let d = 0; d < dropCount; d++) {
    let posX = 1 + rng() * (cols - 3);
    let posY = 1 + rng() * (rows - 3);
    let dirX = 0;
    let dirY = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;

    for (let step = 0; step < maxSteps; step++) {
      const nodeX = Math.floor(posX);
      const nodeY = Math.floor(posY);
      if (nodeX < 1 || nodeX >= cols - 2 || nodeY < 1 || nodeY >= rows - 2) break;

      const idx = nodeY * cols + nodeX;
      const cellOffsetX = posX - nodeX;
      const cellOffsetY = posY - nodeY;

      const hNW = elev[idx];
      const hNE = elev[idx + 1];
      const hSW = elev[idx + cols];
      const hSE = elev[idx + cols + 1];

      const gradX = (hNE - hNW) * (1 - cellOffsetY) + (hSE - hSW) * cellOffsetY;
      const gradY = (hSW - hNW) * (1 - cellOffsetX) + (hSE - hNE) * cellOffsetX;
      const heightOld =
        hNW * (1 - cellOffsetX) * (1 - cellOffsetY) +
        hNE * cellOffsetX * (1 - cellOffsetY) +
        hSW * (1 - cellOffsetX) * cellOffsetY +
        hSE * cellOffsetX * cellOffsetY;

      if (heightOld <= 1.0) break;

      dirX = dirX * inertia - gradX * (1 - inertia);
      dirY = dirY * inertia - gradY * (1 - inertia);
      const len = Math.hypot(dirX, dirY);
      if (len < 1e-5) {
        const ang = rng() * Math.PI * 2;
        dirX = Math.cos(ang);
        dirY = Math.sin(ang);
      } else {
        dirX /= len;
        dirY /= len;
      }

      posX += dirX;
      posY += dirY;
      if (posX < 1 || posX >= cols - 2 || posY < 1 || posY >= rows - 2) break;

      const newNodeX = Math.floor(posX);
      const newNodeY = Math.floor(posY);
      const newOx = posX - newNodeX;
      const newOy = posY - newNodeY;
      const nIdx = newNodeY * cols + newNodeX;
      const heightNew =
        elev[nIdx] * (1 - newOx) * (1 - newOy) +
        elev[nIdx + 1] * newOx * (1 - newOy) +
        elev[nIdx + cols] * (1 - newOx) * newOy +
        elev[nIdx + cols + 1] * newOx * newOy;

      const deltaHeight = heightNew - heightOld;
      const capacity = Math.max(
        -deltaHeight * speed * water * sedimentCapacityFactor,
        minSedimentCapacity
      );

      if (sediment > capacity || deltaHeight > 0) {
        const amountToDeposit =
          deltaHeight > 0
            ? Math.min(deltaHeight, sediment)
            : (sediment - capacity) * depositSpeed;
        sediment -= amountToDeposit;

        elev[idx] += amountToDeposit * (1 - cellOffsetX) * (1 - cellOffsetY);
        elev[idx + 1] += amountToDeposit * cellOffsetX * (1 - cellOffsetY);
        elev[idx + cols] += amountToDeposit * (1 - cellOffsetX) * cellOffsetY;
        elev[idx + cols + 1] += amountToDeposit * cellOffsetX * cellOffsetY;
      } else {
        const amountToErode = Math.min(
          (capacity - sediment) * erodeSpeed,
          -deltaHeight * 0.85
        );
        if (amountToErode > 0) {
          const w00 = (1 - cellOffsetX) * (1 - cellOffsetY);
          const w10 = cellOffsetX * (1 - cellOffsetY);
          const w01 = (1 - cellOffsetX) * cellOffsetY;
          const w11 = cellOffsetX * cellOffsetY;
          elev[idx] -= amountToErode * w00;
          elev[idx + 1] -= amountToErode * w10;
          elev[idx + cols] -= amountToErode * w01;
          elev[idx + cols + 1] -= amountToErode * w11;
          sediment += amountToErode;
        }
      }

      speed = Math.sqrt(Math.max(0.05, speed * speed + Math.max(-50, -deltaHeight) * gravity));
      water *= 1 - evaporateSpeed;
    }
  }
}

/**
 * Priority-Flood depression filling + D8 steepest-descent flow accumulation solver.
 * Ensures continuous, connected drainage networks from every peak/cirque to the sea.
 */
function fillDepressions(
  elev: Float32Array,
  cols: number,
  rows: number
): Float32Array {
  const total = cols * rows;
  const filled = new Float32Array(elev);
  const visited = new Uint8Array(total);

  // Binary min-heap of [cellIndex, elevation]
  const heapIdx = new Int32Array(total);
  const heapVal = new Float32Array(total);
  let heapSize = 0;

  const push = (idx: number, val: number) => {
    let i = heapSize++;
    heapIdx[i] = idx;
    heapVal[i] = val;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapVal[p] <= val) break;
      heapIdx[i] = heapIdx[p];
      heapVal[i] = heapVal[p];
      i = p;
    }
    heapIdx[i] = idx;
    heapVal[i] = val;
  };

  const pop = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx[--heapSize];
    const lastVal = heapVal[heapSize];
    if (heapSize > 0) {
      let i = 0;
      const half = heapSize >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < heapSize && heapVal[right] < heapVal[child]) {
          child = right;
        }
        if (lastVal <= heapVal[child]) break;
        heapIdx[i] = heapIdx[child];
        heapVal[i] = heapVal[child];
        i = child;
      }
      heapIdx[i] = lastIdx;
      heapVal[i] = lastVal;
    }
    return top;
  };

  // Seed priority queue with perimeter & submerged ocean boundary cells
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1 || elev[idx] < -1.5) {
        visited[idx] = 1;
        push(idx, filled[idx]);
      }
    }
  }

  const dx = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dy = [-1, -1, -1, 0, 0, 1, 1, 1];

  while (heapSize > 0) {
    const idx = pop();
    const h = filled[idx];
    const r = Math.floor(idx / cols);
    const c = idx - r * cols;

    for (let k = 0; k < 8; k++) {
      const nc = c + dx[k];
      const nr = r + dy[k];
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (visited[nIdx]) continue;
      visited[nIdx] = 1;
      // Add tiny epsilon gradient so flat basins drain cleanly downhill
      const minOutflow = h + 0.015;
      if (filled[nIdx] < minOutflow) {
        filled[nIdx] = minOutflow;
      }
      push(nIdx, filled[nIdx]);
    }
  }

  return filled;
}

function computeFlowAccumulation(
  elev: Float32Array,
  cols: number,
  rows: number
): Float32Array {
  const total = cols * rows;
  const hydroElev = fillDepressions(elev, cols, rows);
  const downstream = new Int32Array(total).fill(-1);
  const rawAccum = new Float32Array(total).fill(1);

  const offsets = [
    [-1, -1, Math.SQRT2],
    [0, -1, 1],
    [1, -1, Math.SQRT2],
    [-1, 0, 1],
    [1, 0, 1],
    [-1, 1, Math.SQRT2],
    [0, 1, 1],
    [1, 1, Math.SQRT2],
  ];

  // 1. Find steepest downslope neighbor on depression-filled surface
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const idx = r * cols + c;
      const h = hydroElev[idx];
      if (elev[idx] < -2) continue;

      let bestSlope = 0;
      let bestTarget = -1;
      for (let k = 0; k < 8; k++) {
        const nc = c + offsets[k][0];
        const nr = r + offsets[k][1];
        const nIdx = nr * cols + nc;
        const drop = (h - hydroElev[nIdx]) / offsets[k][2];
        if (drop > bestSlope) {
          bestSlope = drop;
          bestTarget = nIdx;
        }
      }
      downstream[idx] = bestTarget;
    }
  }

  // 2. Sort cells from highest hydro elevation to lowest so flow accumulates in one topological pass
  const order = new Int32Array(total);
  for (let i = 0; i < total; i++) order[i] = i;
  order.sort((a, b) => hydroElev[b] - hydroElev[a]);

  for (let i = 0; i < total; i++) {
    const idx = order[i];
    const target = downstream[idx];
    if (target >= 0) {
      rawAccum[target] += rawAccum[idx];
    }
  }

  // 3. Log-normalize flow accumulation + 1-cell neighborhood dilation for crisp continuous dendritic channels
  const normFlow = new Float32Array(total);
  const maxLog = Math.log1p(Math.max(95, total * 0.055));
  for (let i = 0; i < total; i++) {
    if (elev[i] < -1.5) {
      normFlow[i] = 0;
    } else {
      normFlow[i] = clamp01(Math.log1p(rawAccum[i] - 1) / maxLog);
    }
  }

  const dilatedFlow = new Float32Array(normFlow);
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const idx = r * cols + c;
      if (elev[idx] < -1.5) continue;
      const nMax = Math.max(
        normFlow[idx - 1],
        normFlow[idx + 1],
        normFlow[idx - cols],
        normFlow[idx + cols]
      );
      if (nMax > 0.32) {
        dilatedFlow[idx] = Math.max(normFlow[idx], nMax * 0.76);
      }
    }
  }
  return dilatedFlow;
}

/**
 * Computes central-difference slope angles (degrees 0..90) for every vertex.
 */
function computeSlopesDeg(
  elev: Float32Array,
  cols: number,
  rows: number,
  cellW: number,
  cellD: number
): Float32Array {
  const slopes = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const r0 = Math.max(0, r - 1);
    const r1 = Math.min(rows - 1, r + 1);
    const dz = (r1 - r0) * cellD;
    for (let c = 0; c < cols; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(cols - 1, c + 1);
      const dx = (c1 - c0) * cellW;
      const dhdx = (elev[r * cols + c1] - elev[r * cols + c0]) / dx;
      const dhdz = (elev[r1 * cols + c] - elev[r0 * cols + c]) / dz;
      const grad = Math.hypot(dhdx, dhdz);
      slopes[r * cols + c] = (Math.atan(grad) * 180) / Math.PI;
    }
  }
  return slopes;
}

/**
 * Samples bilinearly from TerrainData at world coordinates (xM, zM).
 */
export function sampleTerrainBilinear(
  data: TerrainData,
  xM: number,
  zM: number
): { elevationM: number; slopeDeg: number; flowAccum: number; glacier: number } {
  const u = clamp01((xM + data.widthM * 0.5) / data.widthM);
  const v = clamp01((zM + data.depthM * 0.5) / data.depthM);
  const gx = u * (data.cols - 1);
  const gz = v * (data.rows - 1);
  const c0 = Math.min(data.cols - 2, Math.floor(gx));
  const r0 = Math.min(data.rows - 2, Math.floor(gz));
  const fx = gx - c0;
  const fz = gz - r0;

  const i00 = r0 * data.cols + c0;
  const i10 = i00 + 1;
  const i01 = i00 + data.cols;
  const i11 = i01 + 1;

  const bilerp = (arr: Float32Array) =>
    arr[i00] * (1 - fx) * (1 - fz) +
    arr[i10] * fx * (1 - fz) +
    arr[i01] * (1 - fx) * fz +
    arr[i11] * fx * fz;

  return {
    elevationM: bilerp(data.elevations),
    slopeDeg: bilerp(data.slopesDeg),
    flowAccum: bilerp(data.flowAccum),
    glacier: bilerp(data.glacierMask),
  };
}

/**
 * Traces the primary central valley river and glacial mountain tributaries
 * following the actual terrain elevation gradient down to the sea.
 */
function buildRiverNetwork(
  data: TerrainData,
  params: TerrainParams,
  noise: SeededNoise2D
): { riverPath: RiverPoint[]; tributaryPaths: RiverPoint[][] } {
  const riverPath: RiverPoint[] = [];
  const zStart = -2750;
  const zEnd = 2280;
  const steps = 110;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = lerp(zStart, zEnd, t);
    const vx = centralValleyX(z, noise);
    // Slight local thalweg hunt across +-90m to follow eroded valley bottom
    let bestX = vx;
    let bestY = Infinity;
    for (let dx = -90; dx <= 90; dx += 18) {
      const sample = sampleTerrainBilinear(data, vx + dx, z);
      if (sample.elevationM < bestY) {
        bestY = sample.elevationM;
        bestX = vx + dx;
      }
    }
    const y = Math.max(params.seaLevelM - 1.5, bestY);
    // River widens gradually from headwater stream (34m) to coastal estuary (155m)
    const width = lerp(34, 96, Math.pow(t, 1.3)) + smoothstep(0.84, 1.0, t) * 95;
    riverPath.push({ x: bestX, y, z, width, flow: 0.25 + t * 0.75 });
  }

  // Enforce monotonic non-increasing downstream river surface elevation for realistic hydraulics
  for (let i = 1; i < riverPath.length; i++) {
    if (riverPath[i].y > riverPath[i - 1].y) {
      riverPath[i].y = riverPath[i - 1].y - 0.15;
    }
  }

  // Trace 4 natural tributaries descending from left & right glacial cirques into the main river
  const tributarySeeds: Array<{ x: number; z: number }> = [
    { x: -1650, z: -120 }, // Left peak cirque meltwater
    { x: 1580, z: -220 },  // Right peak cirque meltwater
    { x: -1220, z: 780 },  // Left foothill ravine
    { x: 1320, z: 650 },   // Right foothill ravine
  ];

  const tributaryPaths: RiverPoint[][] = [];
  for (const start of tributarySeeds) {
    const pts: RiverPoint[] = [];
    let cx = start.x;
    let cz = start.z;
    const maxSteps = 48;

    for (let s = 0; s < maxSteps; s++) {
      const sample = sampleTerrainBilinear(data, cx, cz);
      pts.push({
        x: cx,
        y: sample.elevationM,
        z: cz,
        width: lerp(12, 24, s / maxSteps),
        flow: 0.2 + 0.5 * (s / maxSteps),
      });

      // Check proximity to main river centerline
      const mainX = centralValleyX(cz, noise);
      if (Math.abs(cx - mainX) < 65 || sample.elevationM <= params.seaLevelM + 1) {
        // Snap final point cleanly into main river
        const joinSample = sampleTerrainBilinear(data, mainX, cz);
        pts.push({
          x: mainX,
          y: joinSample.elevationM,
          z: cz,
          width: 24,
          flow: 0.7,
        });
        break;
      }

      // Steepest descent + gentle bias toward central valley
      let bestNx = cx;
      let bestNz = cz + 55;
      let bestScore = Infinity;
      const stepDist = 75;
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const nx = cx + Math.cos(ang) * stepDist;
        const nz = cz + Math.sin(ang) * stepDist;
        const ny = sampleTerrainBilinear(data, nx, nz).elevationM;
        const toValley = Math.abs(nx - centralValleyX(nz, noise)) * 0.04;
        const score = ny + toValley;
        if (score < bestScore) {
          bestScore = score;
          bestNx = nx;
          bestNz = nz;
        }
      }
      cx = bestNx;
      cz = bestNz;
    }

    for (let i = 1; i < pts.length; i++) {
      if (pts[i].y > pts[i - 1].y) {
        pts[i].y = pts[i - 1].y - 0.1;
      }
    }
    if (pts.length >= 4) tributaryPaths.push(pts);
  }

  return { riverPath, tributaryPaths };
}

/**
 * Main pure TerrainData generator. Runs in Web Worker in browser or directly in unit tests.
 */
export function generateTerrainData(params: TerrainParams): TerrainData {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const spec = QUALITY_SPECS[params.quality] ?? QUALITY_SPECS.high;
  const cols = spec.segX + 1;
  const rows = spec.segZ + 1;
  const total = cols * rows;

  const noise = new SeededNoise2D(params.seed);
  const elevations = new Float32Array(total);
  const glacierMask = new Float32Array(total);

  const cellW = params.widthM / spec.segX;
  const cellD = params.depthM / spec.segZ;

  // 1. Synthesize base heightmap
  for (let r = 0; r < rows; r++) {
    const z = -params.depthM * 0.5 + r * cellD;
    for (let c = 0; c < cols; c++) {
      const x = -params.widthM * 0.5 + c * cellW;
      const idx = r * cols + c;
      const res = computeBaseElevationAt(x, z, params, noise);
      elevations[idx] = res.elev;
      glacierMask[idx] = res.glacierPotential;
    }
  }

  // 2. Apply thermal & hydraulic erosion approximations
  applyThermalErosion(
    elevations,
    cols,
    rows,
    cellW,
    cellD,
    Math.round(spec.thermalIterations * (0.4 + params.erosionIntensity * 0.9)),
    params.erosionIntensity
  );

  applyHydraulicErosion(
    elevations,
    cols,
    rows,
    Math.round(spec.erosionDrops * (0.25 + params.erosionIntensity)),
    params.erosionIntensity,
    params.seed
  );

  // 3. Re-normalize the tallest peak to match params.maxElevationM * mountainHeightScale cleanly
  let rawMax = -Infinity;
  let peakLeftM = -Infinity;
  let peakRightM = -Infinity;
  for (let r = 0; r < rows; r++) {
    const z = -params.depthM * 0.5 + r * cellD;
    for (let c = 0; c < cols; c++) {
      const x = -params.widthM * 0.5 + c * cellW;
      const e = elevations[r * cols + c];
      if (e > rawMax) rawMax = e;
      if (x < 0 && e > peakLeftM) peakLeftM = e;
      if (x >= 0 && e > peakRightM) peakRightM = e;
    }
  }

  const desiredPeak = params.maxElevationM * params.mountainHeightScale;
  if (rawMax > 400) {
    const rescale = desiredPeak / rawMax;
    for (let i = 0; i < total; i++) {
      if (elevations[i] > 0) {
        elevations[i] *= rescale;
      }
    }
    peakLeftM *= rescale;
    peakRightM *= rescale;
  }

  // 4. Compute slopes & hydrological flow accumulation
  const slopesDeg = computeSlopesDeg(elevations, cols, rows, cellW, cellD);
  const flowAccum = computeFlowAccumulation(elevations, cols, rows);

  // Refine glacier mask using actual post-erosion elevation and slope
  for (let i = 0; i < total; i++) {
    const e = elevations[i];
    const slope = slopesDeg[i];
    const elevFit = smoothstep(1850, 2350, e) * (1 - smoothstep(3550, 4150, e));
    const slopeFit = 1 - smoothstep(38, 60, slope);
    glacierMask[i] = clamp01(glacierMask[i] * 0.78 + elevFit * 0.52) * slopeFit;
  }

  // 5. Compute summary statistics
  let minElev = Infinity;
  let maxElev = -Infinity;
  let sumElev = 0;
  let landCells = 0;
  let waterCells = 0;
  let snowCells = 0;

  const snowElevThreshold = lerp(2950, 1480, params.snowCoverage);

  for (let i = 0; i < total; i++) {
    const e = elevations[i];
    if (e < minElev) minElev = e;
    if (e > maxElev) maxElev = e;
    sumElev += e;
    if (e <= params.seaLevelM) {
      waterCells++;
    } else {
      landCells++;
      const slopeAmt = clamp01(1 - Math.cos((slopesDeg[i] * Math.PI) / 180));
      const slopeSnowBias = slopeAmt * 950;
      const canHoldSnow = slopesDeg[i] < 58;
      if ((canHoldSnow && e > snowElevThreshold + slopeSnowBias) || (params.showGlaciers && glacierMask[i] > 0.24)) {
        snowCells++;
      }
    }
  }

  const cellAreaKm2 = (cellW * cellD) / 1_000_000;
  const stats: TerrainStats = {
    minElevationM: minElev,
    maxElevationM: maxElev,
    meanElevationM: sumElev / total,
    peakLeftM,
    peakRightM,
    landAreaKm2: landCells * cellAreaKm2,
    waterAreaKm2: waterCells * cellAreaKm2,
    snowGlacierAreaKm2: snowCells * cellAreaKm2,
    vertexCount: total,
    triangleCount: spec.segX * spec.segZ * 2,
    generationMs:
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };

  const data: TerrainData = {
    cols,
    rows,
    widthM: params.widthM,
    depthM: params.depthM,
    elevations,
    slopesDeg,
    flowAccum,
    glacierMask,
    riverPath: [],
    tributaryPaths: [],
    stats,
  };

  const { riverPath, tributaryPaths } = buildRiverNetwork(data, params, noise);
  data.riverPath = riverPath;
  data.tributaryPaths = tributaryPaths;

  return data;
}

/**
 * Extracts a 1D cross-section elevation profile along either the X axis (constant Z)
 * or Z axis (constant X), normalized position t in [0..1].
 */
export function extractCrossSection(
  data: TerrainData,
  axis: 'x' | 'z',
  positionNorm: number,
  sampleCount = 180
): CrossSectionSample[] {
  const t = clamp(positionNorm, 0, 1);
  const samples: CrossSectionSample[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const u = i / (sampleCount - 1);
    const xM =
      axis === 'x'
        ? lerp(-data.widthM * 0.5, data.widthM * 0.5, u)
        : lerp(-data.widthM * 0.5, data.widthM * 0.5, t);
    const zM =
      axis === 'z'
        ? lerp(-data.depthM * 0.5, data.depthM * 0.5, u)
        : lerp(-data.depthM * 0.5, data.depthM * 0.5, t);

    const s = sampleTerrainBilinear(data, xM, zM);
    samples.push({
      coordM: axis === 'x' ? xM : zM,
      elevationM: s.elevationM,
      slopeDeg: s.slopeDeg,
      flowAccum: s.flowAccum,
    });
  }
  return samples;
}

/**
 * Infers a clean human-readable geological biome label at a probed terrain point.
 */
export function classifyTerrainBiome(
  elevationM: number,
  slopeDeg: number,
  flowAccum: number,
  params: TerrainParams
): string {
  if (elevationM <= params.seaLevelM - 10) return 'Deep Ocean Shelf';
  if (elevationM <= params.seaLevelM) return 'Shallow Coastal Water';
  if (elevationM <= params.seaLevelM + 14) return 'Coastal Sand & Beach';
  if (flowAccum > 0.52 && elevationM < 2200) return 'River Drainage Channel';
  const snowLine = lerp(3200, 1850, params.snowCoverage);
  if (elevationM > snowLine + slopeDeg * 24) {
    return slopeDeg > 42 ? 'Alpine Cliff & Rock' : 'Snowpack & Summit';
  }
  if (params.showGlaciers && elevationM > 2050 && elevationM < 3400 && slopeDeg < 26) {
    return 'Glacier & Ice Field';
  }
  if (elevationM > 1450 || slopeDeg > 34) return 'Exposed Granite Slope';
  return 'Green Foothill Forest';
}
