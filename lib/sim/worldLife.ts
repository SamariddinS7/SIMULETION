import {
  getCoastalIslands,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from './hydrology';
import {
  generateWorldInfrastructure,
  sampleLoopPoint,
  WorldInfrastructurePlan,
} from './worldInfrastructure';
import {
  HydrologicalScenarioId,
  MissionConfig,
  ScenarioDefinition,
  Vec2,
} from './types';

export type PedestrianRole = 'tourist' | 'resident';
export type PedestrianZone =
  | 'north_beach'
  | 'south_beach'
  | 'island_main'
  | 'island_north'
  | 'north_town'
  | 'south_town';

export type VehicleKind = 'sedan' | 'suv' | 'shuttle_van' | 'bus' | 'patrol';

export interface PedestrianNpcState {
  id: string;
  role: PedestrianRole;
  zone: PedestrianZone;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  targetX: number;
  targetZ: number;
  headingRad: number;
  speedMps: number;
  baseSpeedMps: number;
  walkPhase: number;
  pauseTimerS: number;
  evacuating: boolean;
  shirtHex: string;
  shortsHex: string;
}

export interface VehicleNpcState {
  id: string;
  kind: VehicleKind;
  loopId: string;
  distanceM: number;
  laneOffsetM: number;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  slopePitchRad: number;
  speedMps: number;
  baseSpeedMps: number;
  wheelPhase: number;
  hazardLights: boolean;
  bodyHex: string;
}

export interface WorldLifeState {
  pedestrians: PedestrianNpcState[];
  vehicles: VehicleNpcState[];
  evacuationActive: boolean;
  totalNpcCount: number;
}

const TOURIST_SHIRTS = ['#F97316', '#06B6D4', '#FACC15', '#EC4899', '#F8FAFC', '#38BDF8', '#FB7185'];
const RESIDENT_SHIRTS = ['#334155', '#475569', '#1E3A5F', '#3F6212', '#7C2D12', '#E2E8F0', '#0F766E'];
const PANTS_COLORS = ['#1E293B', '#334155', '#78350F', '#475569', '#0F172A'];
const VEHICLE_COLORS = ['#E2E8F0', '#1E293B', '#3B82F6', '#DC2626', '#64748B', '#D97706', '#0F766E', '#F8FAFC'];

function seededFrac(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildPedestrians(
  plan: WorldInfrastructurePlan,
  scenario: ScenarioDefinition
): PedestrianNpcState[] {
  const out: PedestrianNpcState[] = [];

  const northCoastSpots = plan.coastalFacilities.filter(
    (f) => f.zone === 'north_beach' && (f.kind === 'boardwalk_deck' || f.kind === 'umbrella_set' || f.kind === 'beach_cafe')
  );
  const southCoastSpots = plan.coastalFacilities.filter(
    (f) => f.zone === 'south_beach' && (f.kind === 'boardwalk_deck' || f.kind === 'umbrella_set' || f.kind === 'beach_cafe')
  );
  const islandMainSpots = plan.coastalFacilities.filter((f) => f.zone === 'island_main');
  const islandNorthSpots = plan.coastalFacilities.filter((f) => f.zone === 'island_north');

  const spawnTouristsFromSpots = (
    spots: typeof northCoastSpots,
    count: number,
    zone: PedestrianZone,
    seedBase: number
  ) => {
    for (let i = 0; i < count; i++) {
      const spot = spots[Math.floor((i / Math.max(1, count)) * spots.length)] ?? spots[0];
      const angle = seededFrac(seedBase + i * 3) * Math.PI * 2;
      const rad = 2.0 + seededFrac(seedBase + i * 5) * 6.5;
      const px = (spot?.x ?? 650) + Math.cos(angle) * rad;
      const pz = (spot?.z ?? -800) + Math.sin(angle) * rad;
      const py = Math.max(0.5, sampleMacroTerrainMeshY(px, pz, scenario).y);

      const nextSpot = spots[(Math.floor((i / Math.max(1, count)) * spots.length) + 1) % Math.max(1, spots.length)] ?? spot;
      out.push({
        id: `npc-tourist-${zone}-${i}`,
        role: 'tourist',
        zone,
        x: px,
        y: py,
        z: pz,
        homeX: px,
        homeZ: pz,
        targetX: nextSpot?.x ?? px - 8,
        targetZ: nextSpot?.z ?? pz + 12,
        headingRad: angle,
        speedMps: 1.05 + seededFrac(seedBase + i * 7) * 0.45,
        baseSpeedMps: 1.05 + seededFrac(seedBase + i * 7) * 0.45,
        walkPhase: seededFrac(seedBase + i * 11) * Math.PI * 2,
        pauseTimerS: seededFrac(seedBase + i * 13) * 2.5,
        evacuating: false,
        shirtHex: TOURIST_SHIRTS[(seedBase + i) % TOURIST_SHIRTS.length],
        shortsHex: PANTS_COLORS[(seedBase + i * 2) % PANTS_COLORS.length],
      });
    }
  };

  spawnTouristsFromSpots(northCoastSpots, 11, 'north_beach', 101);
  spawnTouristsFromSpots(southCoastSpots, 11, 'south_beach', 202);
  spawnTouristsFromSpots(islandMainSpots, 3, 'island_main', 303);
  spawnTouristsFromSpots(islandNorthSpots, 3, 'island_north', 404);

  const spawnResidents = (
    district: 'north_town' | 'south_town',
    count: number,
    seedBase: number
  ) => {
    const bldgs = plan.buildings.filter((b) => b.district === district);
    const park = plan.parks.find((p) => p.district === district);
    for (let i = 0; i < count; i++) {
      const b = bldgs[i % Math.max(1, bldgs.length)];
      const angle = seededFrac(seedBase + i * 9) * Math.PI * 2;
      const sx = (b?.x ?? 0) + Math.cos(angle) * 15;
      const sz = (b?.z ?? (district === 'north_town' ? -450 : 450)) + Math.sin(angle) * 15;
      const sy = Math.max(1.0, sampleMacroTerrainMeshY(sx, sz, scenario).y);

      const targetB = bldgs[(i + 3) % Math.max(1, bldgs.length)];
      const tx = i % 3 === 0 && park ? park.x + Math.cos(i) * 18 : targetB?.x ?? sx + 20;
      const tz = i % 3 === 0 && park ? park.z + Math.sin(i) * 18 : targetB?.z ?? sz;

      out.push({
        id: `npc-resident-${district}-${i}`,
        role: 'resident',
        zone: district,
        x: sx,
        y: sy,
        z: sz,
        homeX: sx,
        homeZ: sz,
        targetX: tx,
        targetZ: tz,
        headingRad: Math.atan2(tz - sz, tx - sx),
        speedMps: 1.2 + seededFrac(seedBase + i * 15) * 0.4,
        baseSpeedMps: 1.2 + seededFrac(seedBase + i * 15) * 0.4,
        walkPhase: seededFrac(seedBase + i * 17) * Math.PI * 2,
        pauseTimerS: seededFrac(seedBase + i * 19) * 1.5,
        evacuating: false,
        shirtHex: RESIDENT_SHIRTS[(seedBase + i) % RESIDENT_SHIRTS.length],
        shortsHex: PANTS_COLORS[(seedBase + i * 3) % PANTS_COLORS.length],
      });
    }
  };

  spawnResidents('north_town', 11, 505);
  spawnResidents('south_town', 11, 606);

  return out;
}

function buildVehicles(plan: WorldInfrastructurePlan): VehicleNpcState[] {
  const out: VehicleNpcState[] = [];
  const assignments: Array<{
    loopIdx: number;
    kind: VehicleKind;
    baseSpeed: number;
    bodyHex?: string;
  }> = [
    { loopIdx: 0, kind: 'bus', baseSpeed: 10.5, bodyHex: '#0284C7' },
    { loopIdx: 0, kind: 'sedan', baseSpeed: 12.8 },
    { loopIdx: 0, kind: 'suv', baseSpeed: 12.2 },
    { loopIdx: 0, kind: 'shuttle_van', baseSpeed: 11.2, bodyHex: '#F59E0B' },
    { loopIdx: 0, kind: 'sedan', baseSpeed: 13.0 },
    { loopIdx: 0, kind: 'patrol', baseSpeed: 14.0, bodyHex: '#1D4ED8' },
    { loopIdx: 1, kind: 'sedan', baseSpeed: 11.4 },
    { loopIdx: 1, kind: 'suv', baseSpeed: 11.0 },
    { loopIdx: 1, kind: 'shuttle_van', baseSpeed: 10.6, bodyHex: '#10B981' },
    { loopIdx: 2, kind: 'sedan', baseSpeed: 11.5 },
    { loopIdx: 2, kind: 'suv', baseSpeed: 11.2 },
    { loopIdx: 2, kind: 'bus', baseSpeed: 9.8, bodyHex: '#0284C7' },
    { loopIdx: 3, kind: 'shuttle_van', baseSpeed: 12.0, bodyHex: '#F59E0B' },
    { loopIdx: 3, kind: 'sedan', baseSpeed: 13.2 },
    { loopIdx: 3, kind: 'suv', baseSpeed: 12.6 },
    { loopIdx: 3, kind: 'sedan', baseSpeed: 12.9 },
    { loopIdx: 4, kind: 'shuttle_van', baseSpeed: 12.0, bodyHex: '#F59E0B' },
    { loopIdx: 4, kind: 'suv', baseSpeed: 12.5 },
    { loopIdx: 4, kind: 'sedan', baseSpeed: 13.4 },
    { loopIdx: 4, kind: 'sedan', baseSpeed: 12.4 },
  ];

  const countsPerLoop = new Map<number, number>();
  const indexInLoop = new Map<number, number>();
  for (const a of assignments) {
    countsPerLoop.set(a.loopIdx, (countsPerLoop.get(a.loopIdx) ?? 0) + 1);
  }

  assignments.forEach((a, i) => {
    const loop = plan.trafficLoops[a.loopIdx % plan.trafficLoops.length];
    const totalInLoop = countsPerLoop.get(a.loopIdx) ?? 1;
    const slot = indexInLoop.get(a.loopIdx) ?? 0;
    indexInLoop.set(a.loopIdx, slot + 1);

    const dist = (slot / totalInLoop) * loop.totalLengthM;
    const laneOffsetM = 2.45;
    const pose = sampleLoopPoint(loop, dist);
    const nx = -Math.sin(pose.headingRad) * laneOffsetM;
    const nz = Math.cos(pose.headingRad) * laneOffsetM;

    out.push({
      id: `npc-veh-${i}`,
      kind: a.kind,
      loopId: loop.id,
      distanceM: dist,
      laneOffsetM,
      x: pose.x + nx,
      y: pose.y,
      z: pose.z + nz,
      headingRad: pose.headingRad,
      slopePitchRad: pose.slopePitchRad,
      speedMps: a.baseSpeed,
      baseSpeedMps: a.baseSpeed,
      wheelPhase: i * 0.8,
      hazardLights: false,
      bodyHex: a.bodyHex ?? VEHICLE_COLORS[i % VEHICLE_COLORS.length],
    });
  });

  return out;
}

export function createInitialWorldLife(scenario: ScenarioDefinition): WorldLifeState {
  const plan = generateWorldInfrastructure(scenario);
  const pedestrians = buildPedestrians(plan, scenario);
  const vehicles = buildVehicles(plan);
  return {
    pedestrians,
    vehicles,
    evacuationActive: false,
    totalNpcCount: pedestrians.length + vehicles.length,
  };
}

function getZoneAnchorList(plan: WorldInfrastructurePlan, zone: PedestrianZone): Vec2[] {
  if (zone === 'north_beach' || zone === 'south_beach') {
    return plan.coastalFacilities
      .filter((f) => f.zone === zone && (f.kind === 'boardwalk_deck' || f.kind === 'beach_cafe' || f.kind === 'beach_shop'))
      .map((f) => ({ x: f.x, z: f.z }));
  }
  if (zone === 'island_main' || zone === 'island_north') {
    return plan.coastalFacilities
      .filter((f) => f.zone === zone)
      .map((f) => ({ x: f.x, z: f.z }));
  }
  const district = zone === 'north_town' ? 'north_town' : 'south_town';
  const pts = plan.buildings
    .filter((b) => b.district === district)
    .map((b) => ({ x: b.x + 14, z: b.z + (district === 'north_town' ? 12 : -12) }));
  const park = plan.parks.find((p) => p.district === district);
  if (park) {
    pts.push({ x: park.x + 16, z: park.z }, { x: park.x - 16, z: park.z });
  }
  return pts;
}

export function stepWorldLife(
  state: WorldLifeState,
  scenario: ScenarioDefinition,
  _config: MissionConfig,
  timeS: number,
  dt: number,
  floodWaterRiseM: number,
  landslideActive: boolean,
  hydrologicalMode: HydrologicalScenarioId
): WorldLifeState {
  if (dt <= 0) return state;

  const plan = generateWorldInfrastructure(scenario);
  const islands = getCoastalIslands(scenario.id);
  const evacuationActive =
    floodWaterRiseM > 0.35 ||
    landslideActive ||
    hydrologicalMode === 'monsoon' ||
    hydrologicalMode === 'landslide' ||
    hydrologicalMode === 'tsunami';

  const pedestrians = state.pedestrians.map((npc, idx) => {
    const w = sampleHydrologyWaterAt(npc.x, npc.z, scenario);
    const localFlooded = w.kind !== null && w.surfaceY + floodWaterRiseM > npc.y - 0.15;
    const isTourist = npc.role === 'tourist';
    const evacuating = (isTourist && (evacuationActive || localFlooded)) || localFlooded;

    let targetX = npc.targetX;
    let targetZ = npc.targetZ;
    let pauseTimerS = npc.pauseTimerS;

    if (evacuating) {
      pauseTimerS = 0;
      if (npc.zone === 'island_main' || npc.zone === 'island_north') {
        const isl = npc.zone === 'island_main' ? islands[0] : islands[1];
        if (isl) {
          targetX = isl.x + Math.cos(idx) * 28;
          targetZ = isl.z + Math.sin(idx) * 28;
        }
      } else {
        targetX = Math.min(npc.homeX - 75, 420);
        targetZ = npc.homeZ;
      }
    } else if (pauseTimerS > 0) {
      pauseTimerS = Math.max(0, pauseTimerS - dt);
    }

    const dx = targetX - npc.x;
    const dz = targetZ - npc.z;
    const dist = Math.hypot(dx, dz);

    if (!evacuating && dist < 2.2) {
      const anchors = getZoneAnchorList(plan, npc.zone);
      if (anchors.length > 0) {
        const pickIdx = Math.floor(
          seededFrac(idx * 31 + Math.floor(timeS * 0.35)) * anchors.length
        ) % anchors.length;
        targetX = anchors[pickIdx].x + (seededFrac(idx + timeS) - 0.5) * 8;
        targetZ = anchors[pickIdx].z + (seededFrac(idx * 2 + timeS) - 0.5) * 8;
      }
      pauseTimerS = isTourist ? 1.8 : 0.8;
    }

    let nx = npc.x;
    let nz = npc.z;
    let headingRad = npc.headingRad;
    let speedMps = 0;
    let walkPhase = npc.walkPhase;

    if (pauseTimerS <= 0 && dist > 1.2) {
      speedMps = evacuating ? npc.baseSpeedMps * 2.35 : npc.baseSpeedMps;
      const stepDist = Math.min(dist, speedMps * dt);
      const dirX = dx / dist;
      const dirZ = dz / dist;

      let pushX = 0;
      let pushZ = 0;
      if (npc.role === 'resident') {
        for (let b = 0; b < plan.buildings.length; b++) {
          const bldg = plan.buildings[b];
          const bdx = npc.x - bldg.x;
          const bdz = npc.z - bldg.z;
          const safeR = Math.max(bldg.widthM, bldg.depthM) * 0.55 + 1.2;
          if (Math.abs(bdx) < safeR && Math.abs(bdz) < safeR) {
            const d = Math.max(0.2, Math.hypot(bdx, bdz));
            pushX += (bdx / d) * 1.4;
            pushZ += (bdz / d) * 1.4;
          }
        }
      }

      const candX = npc.x + (dirX + pushX * 0.5) * stepDist;
      const candZ = npc.z + (dirZ + pushZ * 0.5) * stepDist;

      const nextWater = sampleHydrologyWaterAt(candX, candZ, scenario);
      if (nextWater.kind === null || evacuating) {
        nx = candX;
        nz = candZ;
      }
      headingRad = Math.atan2(dirZ, dirX);
      walkPhase += speedMps * dt * 3.8;
    }

    const ny = Math.max(0.45, sampleMacroTerrainMeshY(nx, nz, scenario).y);

    return {
      ...npc,
      x: nx,
      y: ny,
      z: nz,
      targetX,
      targetZ,
      headingRad,
      speedMps,
      walkPhase,
      pauseTimerS,
      evacuating,
    };
  });

  const loopMap = new Map(plan.trafficLoops.map((l) => [l.id, l]));
  const vehiclesByLoop = new Map<string, VehicleNpcState[]>();
  for (const v of state.vehicles) {
    const arr = vehiclesByLoop.get(v.loopId) ?? [];
    arr.push(v);
    vehiclesByLoop.set(v.loopId, arr);
  }

  const vehicles = state.vehicles.map((veh) => {
    const loop = loopMap.get(veh.loopId);
    if (!loop) return veh;

    const peers = vehiclesByLoop.get(veh.loopId) ?? [];
    let minGapM = Infinity;
    for (const peer of peers) {
      if (peer.id === veh.id) continue;
      let gap = peer.distanceM - veh.distanceM;
      if (gap < 0) gap += loop.totalLengthM;
      if (gap > 0.1 && gap < minGapM) {
        minGapM = gap;
      }
    }

    const desiredMult = evacuationActive && loop.isCoastalEvacRoute ? 1.42 : evacuationActive ? 1.15 : 1.0;
    const targetSpeed =
      minGapM < 9.5
        ? 0
        : minGapM < 22
          ? veh.baseSpeedMps * desiredMult * ((minGapM - 9.5) / 12.5)
          : veh.baseSpeedMps * desiredMult;

    const accelAlpha = 1 - Math.exp(-Math.max(0, dt) * 2.8);
    const speedMps = veh.speedMps + (targetSpeed - veh.speedMps) * accelAlpha;
    let nextDist = (veh.distanceM + speedMps * dt) % loop.totalLengthM;
    if (nextDist < 0) nextDist += loop.totalLengthM;

    const pose = sampleLoopPoint(loop, nextDist);
    const nx = pose.x - Math.sin(pose.headingRad) * veh.laneOffsetM;
    const nz = pose.z + Math.cos(pose.headingRad) * veh.laneOffsetM;

    return {
      ...veh,
      distanceM: nextDist,
      x: nx,
      y: pose.y,
      z: nz,
      headingRad: pose.headingRad,
      slopePitchRad: pose.slopePitchRad,
      speedMps,
      wheelPhase: veh.wheelPhase + speedMps * dt * 2.4,
      hazardLights: evacuationActive,
    };
  });

  return {
    pedestrians,
    vehicles,
    evacuationActive,
    totalNpcCount: pedestrians.length + vehicles.length,
  };
}
