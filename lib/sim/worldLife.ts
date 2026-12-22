import {
  getCoastalIslands,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
  SOIL_BELOW_ASPHALT_M,
} from './hydrology';
import {
  computeCoastalSurgeM,
  evaluateIntersectionSignal,
  EvacuationShelterSpec,
  generateWorldInfrastructure,
  IntersectionNodeSpec,
  PedestrianGraphNode,
  PedestrianGraphSegment,
  RoadHitInfo,
  RoadKind,
  sampleLoopPoint,
  SignalAspect,
  TrafficLoopSpec,
  WorldInfrastructurePlan,
} from './worldInfrastructure';
import {
  HydrologicalScenarioId,
  MissionConfig,
  ScenarioDefinition,
  ScenarioId,
} from './types';

export type PedestrianRole = 'tourist' | 'resident';
export type PedestrianZone =
  | 'north_beach'
  | 'south_beach'
  | 'island_main'
  | 'island_north'
  | 'north_town'
  | 'south_town';

export type PedestrianBehaviorState =
  | 'walking'
  | 'waiting_crosswalk'
  | 'crossing'
  | 'waiting_bus'
  | 'entering_building'
  | 'inside_building'
  | 'exiting_building'
  | 'swimming'
  | 'sunbathing'
  | 'resting_shade'
  | 'dining_tea'
  | 'hiking_forest'
  | 'evacuating'
  | 'sheltered';

export type VehicleKind = 'sedan' | 'suv' | 'shuttle_van' | 'bus' | 'patrol';

export type VehicleBehaviorState =
  | 'driving'
  | 'yielding_light'
  | 'yielding_ped'
  | 'yielding_vehicle'
  | 'blocked_hazard'
  | 'rerouting'
  | 'evacuating';

export interface TrafficSignalState {
  intersectionId: string;
  nsAspect: SignalAspect;
  ewAspect: SignalAspect;
  pedNsGo: boolean;
  pedEwGo: boolean;
}

export interface WorldHazardZone {
  x: number;
  z: number;
  radiusM: number;
}

export interface RoadblockSpec {
  id: string;
  roadId: string;
  kind: RoadKind;
  isBridge: boolean;
  x: number;
  y: number;
  z: number;
  yawRad: number;
  widthM: number;
  radiusM: number;
  createdAtS: number;
}

export interface PedestrianNpcState {
  id: string;
  role: PedestrianRole;
  zone: PedestrianZone;
  behavior: PedestrianBehaviorState;
  segmentId: string;
  segmentT: number;
  direction: 1 | -1;
  laneOffsetM: number;
  targetShelterId: string | null;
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
  activityTimerS?: number;
  activityTargetX?: number;
  activityTargetY?: number;
  activityTargetZ?: number;
  activityYawRad?: number;
  activityAnchorId?: string;
}

export interface VehicleNpcState {
  id: string;
  kind: VehicleKind;
  loopId: string;
  homeLoopId?: string;
  detoured?: boolean;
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
  behavior: VehicleBehaviorState;
  braking: boolean;
  hazardLights: boolean;
  bodyHex: string;
}

export interface WorldLifeState {
  pedestrians: PedestrianNpcState[];
  vehicles: VehicleNpcState[];
  trafficSignals: TrafficSignalState[];
  evacuationActive: boolean;
  totalNpcCount: number;
  activeYieldEvents: number;
  blockedRoadCount: number;
  reroutedVehicleCount: number;
  floodedRoadCount: number;
  shelteredCount: number;
  evacuatingCount: number;
  coastalSurgeM: number;
}

interface ActivityAnchor {
  id: string;
  x: number;
  y: number;
  z: number;
  yawRad: number;
  zone: PedestrianZone;
  returnX?: number;
  returnZ?: number;
}

interface InfraGraphCache {
  nodeMap: Map<string, PedestrianGraphNode>;
  segMap: Map<string, PedestrianGraphSegment>;
  adjByNode: Map<string, PedestrianGraphSegment[]>;
  interMap: Map<string, IntersectionNodeSpec>;
  signalizedIntersections: IntersectionNodeSpec[];
  loopMap: Map<string, TrafficLoopSpec>;
  shelterByZone: Map<string, EvacuationShelterSpec>;
  busStopNodeIds: Set<string>;
  swimAnchors: Map<PedestrianZone, ActivityAnchor[]>;
  sunbathAnchors: Map<PedestrianZone, ActivityAnchor[]>;
  shadeAnchors: Map<PedestrianZone, ActivityAnchor[]>;
  teaAnchors: Map<PedestrianZone, ActivityAnchor[]>;
  buildingDoors: Map<PedestrianZone, ActivityAnchor[]>;
  forestTrails: Map<PedestrianZone, ActivityAnchor[]>;
}

const GRAPH_CACHE = new Map<ScenarioId, InfraGraphCache>();

const TOURIST_SHIRTS = ['#F97316', '#06B6D4', '#FACC15', '#EC4899', '#F8FAFC', '#38BDF8', '#FB7185', '#10B981'];
const RESIDENT_SHIRTS = ['#334155', '#475569', '#1E3A5F', '#3F6212', '#7C2D12', '#E2E8F0', '#0F766E', '#B45309', '#1D4ED8'];
const PANTS_COLORS = ['#1E293B', '#334155', '#78350F', '#475569', '#0F172A', '#374151'];
const VEHICLE_COLORS = ['#E2E8F0', '#1E293B', '#3B82F6', '#DC2626', '#64748B', '#D97706', '#0F766E', '#F8FAFC', '#0284C7', '#94A3B8'];

function seededFrac(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function getGraphCache(plan: WorldInfrastructurePlan, scenario?: ScenarioDefinition): InfraGraphCache {
  const existing = GRAPH_CACHE.get(plan.scenarioId);
  if (existing) return existing;

  const nodeMap = new Map<string, PedestrianGraphNode>();
  for (const n of plan.pedestrianNodes) nodeMap.set(n.id, n);

  const segMap = new Map<string, PedestrianGraphSegment>();
  const adjByNode = new Map<string, PedestrianGraphSegment[]>();
  for (const seg of plan.pedestrianSegments) {
    segMap.set(seg.id, seg);
    const listA = adjByNode.get(seg.aId);
    if (listA) listA.push(seg);
    else adjByNode.set(seg.aId, [seg]);

    const listB = adjByNode.get(seg.bId);
    if (listB) listB.push(seg);
    else adjByNode.set(seg.bId, [seg]);
  }

  const interMap = new Map<string, IntersectionNodeSpec>();
  const signalizedIntersections: IntersectionNodeSpec[] = [];
  for (const inter of plan.intersections) {
    interMap.set(inter.id, inter);
    if (inter.hasTrafficSignal) signalizedIntersections.push(inter);
  }

  const loopMap = new Map<string, TrafficLoopSpec>();
  for (const loop of plan.trafficLoops) loopMap.set(loop.id, loop);

  const shelterByZone = new Map<string, EvacuationShelterSpec>();
  for (const s of plan.evacuationShelters) shelterByZone.set(s.zone, s);

  const busStopNodeIds = new Set<string>(plan.busStops.map((b) => b.sidewalkNodeId));

  const pushAnchor = (map: Map<PedestrianZone, ActivityAnchor[]>, a: ActivityAnchor) => {
    const arr = map.get(a.zone);
    if (arr) arr.push(a);
    else map.set(a.zone, [a]);
  };

  const swimAnchors = new Map<PedestrianZone, ActivityAnchor[]>();
  const sunbathAnchors = new Map<PedestrianZone, ActivityAnchor[]>();
  const shadeAnchors = new Map<PedestrianZone, ActivityAnchor[]>();
  const teaAnchors = new Map<PedestrianZone, ActivityAnchor[]>();
  const buildingDoors = new Map<PedestrianZone, ActivityAnchor[]>();
  const forestTrails = new Map<PedestrianZone, ActivityAnchor[]>();

  // Coastal facilities: shade under umbrellas/cabanas, sunbathing on sand, tea/dining at beach cafes/shops, shallow surf swimming
  for (const f of plan.coastalFacilities) {
    const zone: PedestrianZone =
      f.zone === 'north_beach' || f.zone === 'south_beach' || f.zone === 'island_main' || f.zone === 'island_north'
        ? f.zone
        : 'north_beach';
    const soilY = scenario ? sampleMacroTerrainMeshY(f.x, f.z, scenario).y + SOIL_BELOW_ASPHALT_M : f.y;
    const baseY = Math.max(f.y, soilY + 0.06);

    if (f.kind === 'umbrella_set' || f.kind === 'cabana_row') {
      pushAnchor(shadeAnchors, {
        id: f.id,
        x: f.x - Math.cos(f.yawRad) * 0.9,
        y: baseY,
        z: f.z + Math.sin(f.yawRad) * 0.9,
        yawRad: f.yawRad,
        zone,
      });

      if (f.kind === 'umbrella_set' && scenario) {
        const sunX = f.x + 2.6;
        const sunZ = f.z + 1.2;
        const sunWater = sampleHydrologyWaterAt(sunX, sunZ, scenario);
        if (sunWater.kind === null) {
          const sunSoil = sampleMacroTerrainMeshY(sunX, sunZ, scenario).y + SOIL_BELOW_ASPHALT_M;
          pushAnchor(sunbathAnchors, {
            id: `sun-${f.id}`,
            x: sunX,
            y: Math.max(baseY, sunSoil + 0.06),
            z: sunZ,
            yawRad: f.yawRad + 0.25,
            zone,
          });
        }
        // Scan seaward (+X) from umbrella to find real shallow surf (depth 0.35m..1.55m)
        if (zone === 'north_beach' || zone === 'south_beach') {
          for (let dx = 10; dx <= 150; dx += 6) {
            const sx = f.x + dx;
            const sz = f.z;
            const w = sampleHydrologyWaterAt(sx, sz, scenario);
            if (w.kind !== null) {
              const bedY = sampleMacroTerrainMeshY(sx, sz, scenario).y;
              const depth = w.surfaceY - bedY;
              if (depth >= 0.35 && depth <= 1.8) {
                pushAnchor(swimAnchors, {
                  id: `swim-${f.id}`,
                  x: sx + 8,
                  y: Math.max(0.5, bedY + SOIL_BELOW_ASPHALT_M, w.surfaceY - 0.15),
                  z: sz,
                  yawRad: 0,
                  zone,
                });
                break;
              }
            }
          }
        }
      }
    } else if (f.kind === 'beach_cafe' || f.kind === 'beach_shop') {
      const tx = f.x + Math.cos(f.yawRad) * (f.widthM * 0.5 + 3.2);
      const tz = f.z - Math.sin(f.yawRad) * (f.widthM * 0.5 + 3.2);
      const tSoil = scenario ? sampleMacroTerrainMeshY(tx, tz, scenario).y + SOIL_BELOW_ASPHALT_M : baseY;
      pushAnchor(teaAnchors, {
        id: `tea-${f.id}`,
        x: tx,
        y: Math.max(baseY, tSoil + 0.08),
        z: tz,
        yawRad: f.yawRad,
        zone,
      });
    }
  }

  // Fallback island swim spots along shallow perimeter if coastal scan didn't cover islands
  if (scenario) {
    const isls = getCoastalIslands(scenario.id);
    const islZones: Array<[PedestrianZone, typeof isls[number] | undefined]> = [
      ['island_main', isls[0]],
      ['island_north', isls[1]],
    ];
    for (const [zName, isl] of islZones) {
      if (!isl) continue;
      for (let a = 0; a < 4; a++) {
        const ang = (a / 4) * Math.PI * 2 + 0.4;
        const rx = isl.rx ?? 80;
        const rz = isl.rz ?? 65;
        const sx = isl.x + Math.cos(ang) * (rx + 14);
        const sz = isl.z + Math.sin(ang) * (rz + 14);
        const w = sampleHydrologyWaterAt(sx, sz, scenario);
        const bedY = sampleMacroTerrainMeshY(sx, sz, scenario).y;
        pushAnchor(swimAnchors, {
          id: `swim-${zName}-${a}`,
          x: sx,
          y: Math.max(0.5, bedY + SOIL_BELOW_ASPHALT_M, (w.kind !== null ? w.surfaceY : 0.9) - 0.12),
          z: sz,
          yawRad: ang,
          zone: zName,
        });
        const ux = isl.x + Math.cos(ang) * (rx - 14);
        const uz = isl.z + Math.sin(ang) * (rz - 14);
        const uSoil = sampleMacroTerrainMeshY(ux, uz, scenario).y + SOIL_BELOW_ASPHALT_M;
        pushAnchor(sunbathAnchors, {
          id: `sun-${zName}-${a}`,
          x: ux,
          y: Math.max(1.2, uSoil + 0.08),
          z: uz,
          yawRad: ang,
          zone: zName,
        });
      }
    }
  }

  // Enterable town buildings + outdoor choyxona/restaurant tea terraces
  const enterableKinds = new Set([
    'choyxona', 'restaurant_cafe', 'shop_corner', 'shopping_mall', 'market_hall', 'chorsu_bazaar',
    'clinic_hospital', 'library_hall', 'cultural_museum', 'school_complex', 'mosque_domed',
    'apartment_mid', 'residential_tower', 'boutique_hotel', 'civic_center', 'bus_terminal',
    'madrasa_arch', 'kindergarten', 'business_bank', 'tech_pavilion', 'office_glass_tower',
    'balcony_block', 'courtyard_house', 'arched_brick_home', 'terraced_villa',
  ]);
  for (const b of plan.buildings) {
    if (!enterableKinds.has(b.kind)) continue;
    const fDirX = Math.sin(b.yawRad);
    const fDirZ = Math.cos(b.yawRad);
    const doorX = b.x + fDirX * (b.depthM * 0.5 + 1.8);
    const doorZ = b.z + fDirZ * (b.depthM * 0.5 + 1.8);
    const dSoil = scenario ? sampleMacroTerrainMeshY(doorX, doorZ, scenario).y + SOIL_BELOW_ASPHALT_M : b.y;
    const anchor: ActivityAnchor = {
      id: b.id,
      x: doorX,
      y: Math.max(b.y, dSoil + 0.06),
      z: doorZ,
      yawRad: b.yawRad,
      zone: b.district,
      returnX: doorX + fDirX * 1.4,
      returnZ: doorZ + fDirZ * 1.4,
    };
    pushAnchor(buildingDoors, anchor);
    if (b.kind === 'choyxona' || b.kind === 'restaurant_cafe') {
      pushAnchor(teaAnchors, {
        ...anchor,
        id: `tea-${b.id}`,
        x: doorX + fDirX * 2.2,
        z: doorZ + fDirZ * 2.2,
      });
    }
  }

  // Green foothill forest/nature hiking trails just outside both towns (dry terrain guaranteed)
  const rawForestPoints: Record<'north_town' | 'south_town', Array<[number, number]>> = {
    north_town: [
      [-482, -455], [-515, -495], [-530, -555], [-495, -620], [-455, -690],
      [95, -858], [160, -866], [230, -855], [-85, -856], [-165, -864],
    ],
    south_town: [
      [-478, 460], [-518, 505], [-528, 565], [-492, 635], [-442, 700],
      [95, 858], [160, 868], [230, 856], [-85, 858], [-165, 866],
    ],
  };
  (['north_town', 'south_town'] as const).forEach((zName) => {
    const pts = rawForestPoints[zName];
    pts.forEach(([tx, tz], i) => {
      if (scenario && sampleHydrologyWaterAt(tx, tz, scenario).kind !== null) return;
      const ty = scenario ? sampleMacroTerrainMeshY(tx, tz, scenario).y + SOIL_BELOW_ASPHALT_M + 0.08 : 42;
      pushAnchor(forestTrails, {
        id: `trail-${zName}-${i}`,
        x: tx,
        y: Math.max(0.6, ty),
        z: tz,
        yawRad: (i * 0.7) % (Math.PI * 2),
        zone: zName,
      });
    });
  });

  const built: InfraGraphCache = {
    nodeMap,
    segMap,
    adjByNode,
    interMap,
    signalizedIntersections,
    loopMap,
    shelterByZone,
    busStopNodeIds,
    swimAnchors,
    sunbathAnchors,
    shadeAnchors,
    teaAnchors,
    buildingDoors,
    forestTrails,
  };
  GRAPH_CACHE.set(plan.scenarioId, built);
  return built;
}

function sampleSegmentPose(
  seg: PedestrianGraphSegment,
  t: number,
  direction: 1 | -1,
  laneOffsetM: number,
  nodeMap: Map<string, PedestrianGraphNode>
): { x: number; z: number; headingRad: number } {
  const a = nodeMap.get(seg.aId);
  const b = nodeMap.get(seg.bId);
  if (!a || !b) return { x: 0, z: 0, headingRad: 0 };

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.max(0.01, Math.hypot(dx, dz));
  const fx = (dx / len) * direction;
  const fz = (dz / len) * direction;
  // Right-hand curb/lane normal
  const nx = -fz;
  const nz = fx;

  return {
    x: a.x + dx * t + nx * laneOffsetM,
    z: a.z + dz * t + nz * laneOffsetM,
    headingRad: Math.atan2(fz, fx),
  };
}

function samplePedestrianGroundY(
  x: number,
  z: number,
  seg: PedestrianGraphSegment | undefined,
  t: number,
  nodeMap: Map<string, PedestrianGraphNode>,
  scenario: ScenarioDefinition
): number {
  const minOverSoil = sampleMacroTerrainMeshY(x, z, scenario).y + SOIL_BELOW_ASPHALT_M + 0.06;
  if (!seg) return Math.max(0.5, minOverSoil);
  const a = nodeMap.get(seg.aId);
  const b = nodeMap.get(seg.bId);
  if (!a || !b) return Math.max(0.5, minOverSoil);
  const segY = a.y + (b.y - a.y) * Math.max(0, Math.min(1, t));
  return Math.max(0.5, segY, minOverSoil);
}

function buildTrafficSignals(
  cache: InfraGraphCache,
  timeS: number,
  evacuationActive: boolean
): TrafficSignalState[] {
  return cache.signalizedIntersections.map((inter) => {
    const s = evaluateIntersectionSignal(inter, timeS, evacuationActive);
    return {
      intersectionId: inter.id,
      nsAspect: s.nsAspect,
      ewAspect: s.ewAspect,
      pedNsGo: s.pedNsGo,
      pedEwGo: s.pedEwGo,
    };
  });
}

function buildPedestrians(
  plan: WorldInfrastructurePlan,
  cache: InfraGraphCache,
  scenario: ScenarioDefinition
): PedestrianNpcState[] {
  const out: PedestrianNpcState[] = [];

  const spawnOnSegments = (
    segments: PedestrianGraphSegment[],
    count: number,
    zone: PedestrianZone,
    role: PedestrianRole,
    seedBase: number,
    shelterId: string | null,
    idPrefix: string
  ) => {
    if (segments.length === 0) return;
    const palette = role === 'tourist' ? TOURIST_SHIRTS : RESIDENT_SHIRTS;
    for (let i = 0; i < count; i++) {
      const seg = segments[(i * 7 + Math.floor(seededFrac(seedBase + i * 3) * segments.length)) % segments.length];
      const t = 0.08 + seededFrac(seedBase + i * 5) * 0.84;
      const direction: 1 | -1 = seededFrac(seedBase + i * 11) >= 0.5 ? 1 : -1;
      const laneOffsetM = 0.55 + seededFrac(seedBase + i * 13) * 0.7;
      const pose = sampleSegmentPose(seg, t, direction, laneOffsetM, cache.nodeMap);
      const py = samplePedestrianGroundY(pose.x, pose.z, seg, t, cache.nodeMap, scenario);
      const endNode = cache.nodeMap.get(direction === 1 ? seg.bId : seg.aId);
      const baseSpeed =
        role === 'tourist'
          ? 1.05 + seededFrac(seedBase + i * 17) * 0.5
          : 1.2 + seededFrac(seedBase + i * 17) * 0.48;

      out.push({
        id: `${idPrefix}-${i}`,
        role,
        zone,
        behavior: seg.kind === 'crosswalk' ? 'crossing' : 'walking',
        segmentId: seg.id,
        segmentT: t,
        direction,
        laneOffsetM,
        targetShelterId: shelterId,
        x: pose.x,
        y: py,
        z: pose.z,
        homeX: pose.x,
        homeZ: pose.z,
        targetX: endNode?.x ?? pose.x,
        targetZ: endNode?.z ?? pose.z,
        headingRad: pose.headingRad,
        speedMps: baseSpeed,
        baseSpeedMps: baseSpeed,
        walkPhase: seededFrac(seedBase + i * 19) * Math.PI * 2,
        pauseTimerS: seededFrac(seedBase + i * 23) * 0.8,
        evacuating: false,
        shirtHex: palette[(seedBase + i) % palette.length],
        shortsHex: PANTS_COLORS[(seedBase + i * 3) % PANTS_COLORS.length],
      });
    }
  };

  const segmentsForZone = (zone: PedestrianZone, kinds: PedestrianGraphSegment['kind'][]) =>
    plan.pedestrianSegments.filter((seg) => {
      if (!kinds.includes(seg.kind)) return false;
      const a = cache.nodeMap.get(seg.aId);
      return a?.zone === zone;
    });

  // 220 pedestrians strictly bound to sidewalks, plazas, crosswalks, and boardwalks
  spawnOnSegments(
    segmentsForZone('north_town', ['sidewalk', 'plaza_walk']),
    74,
    'north_town',
    'resident',
    101,
    cache.shelterByZone.get('north_town')?.id ?? null,
    'npc-resident-north_town'
  );
  spawnOnSegments(
    segmentsForZone('south_town', ['sidewalk', 'plaza_walk']),
    74,
    'south_town',
    'resident',
    211,
    cache.shelterByZone.get('south_town')?.id ?? null,
    'npc-resident-south_town'
  );
  spawnOnSegments(
    segmentsForZone('north_beach', ['boardwalk']),
    24,
    'north_beach',
    'tourist',
    307,
    cache.shelterByZone.get('north_town')?.id ?? null,
    'npc-tourist-north_beach'
  );
  spawnOnSegments(
    segmentsForZone('south_beach', ['boardwalk']),
    24,
    'south_beach',
    'tourist',
    409,
    cache.shelterByZone.get('south_town')?.id ?? null,
    'npc-tourist-south_beach'
  );
  spawnOnSegments(
    segmentsForZone('island_main', ['boardwalk']),
    12,
    'island_main',
    'tourist',
    521,
    cache.shelterByZone.get('island_main')?.id ?? null,
    'npc-tourist-island_main'
  );
  spawnOnSegments(
    segmentsForZone('island_north', ['boardwalk']),
    12,
    'island_north',
    'tourist',
    631,
    cache.shelterByZone.get('island_north')?.id ?? null,
    'npc-tourist-island_north'
  );

  // Assign diverse realistic initial human activities across beaches, cafes, buildings, and forest trails
  const pick = <T,>(arr: T[] | undefined, idx: number): T | undefined =>
    arr && arr.length > 0 ? arr[idx % arr.length] : undefined;

  out.forEach((npc, i) => {
    const r = seededFrac(i * 53 + 17);
    if (npc.role === 'tourist') {
      if (r < 0.24) {
        const a = pick(cache.swimAnchors.get(npc.zone), i);
        if (a) {
          npc.behavior = 'swimming';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.activityTimerS = 14 + seededFrac(i * 7) * 18;
          npc.speedMps = npc.baseSpeedMps * 0.72;
        }
      } else if (r < 0.48) {
        const a = pick(cache.sunbathAnchors.get(npc.zone), i);
        if (a) {
          npc.behavior = 'sunbathing';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.headingRad = a.yawRad;
          npc.activityTimerS = 18 + seededFrac(i * 11) * 24;
          npc.speedMps = 0;
        }
      } else if (r < 0.70) {
        const a = pick(cache.shadeAnchors.get(npc.zone), i);
        if (a) {
          npc.behavior = 'resting_shade';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.headingRad = a.yawRad;
          npc.activityTimerS = 15 + seededFrac(i * 13) * 20;
          npc.speedMps = 0;
        }
      } else if (r < 0.86) {
        const a = pick(cache.teaAnchors.get(npc.zone), i);
        if (a) {
          npc.behavior = 'dining_tea';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.headingRad = a.yawRad;
          npc.activityTimerS = 16 + seededFrac(i * 19) * 18;
          npc.speedMps = 0;
        }
      }
    } else {
      if (r < 0.14) {
        const a = pick(cache.teaAnchors.get(npc.zone), i);
        if (a) {
          npc.behavior = 'dining_tea';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.headingRad = a.yawRad;
          npc.activityTimerS = 12 + seededFrac(i * 19) * 18;
          npc.speedMps = 0;
        }
      } else if (r < 0.25) {
        const a = pick(cache.buildingDoors.get(npc.zone), i);
        if (a) {
          npc.behavior = r < 0.19 ? 'entering_building' : 'inside_building';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          npc.activityTargetX = a.x; npc.activityTargetY = a.y; npc.activityTargetZ = a.z;
          npc.activityAnchorId = a.id;
          npc.activityYawRad = a.yawRad;
          npc.headingRad = a.yawRad;
          npc.activityTimerS = 6 + seededFrac(i * 23) * 10;
          npc.speedMps = npc.behavior === 'entering_building' ? npc.baseSpeedMps * 0.9 : 0;
        }
      } else if (r < 0.36) {
        const a = pick(cache.forestTrails.get(npc.zone), i);
        if (a) {
          npc.behavior = 'hiking_forest';
          npc.x = a.x; npc.y = a.y; npc.z = a.z;
          const nextIdx = (i + 1) % (cache.forestTrails.get(npc.zone)?.length ?? 1);
          const nextPt = pick(cache.forestTrails.get(npc.zone), nextIdx) ?? a;
          npc.activityTargetX = nextPt.x;
          npc.activityTargetY = nextPt.y;
          npc.activityTargetZ = nextPt.z;
          npc.activityAnchorId = String(nextIdx);
          npc.activityTimerS = 24 + seededFrac(i * 29) * 18;
          npc.speedMps = npc.baseSpeedMps * 0.95;
        }
      }
    }
  });

  return out;
}

function buildVehicles(plan: WorldInfrastructurePlan): VehicleNpcState[] {
  const out: VehicleNpcState[] = [];
  // 64 vehicles distributed evenly across all 7 interconnected traffic loops
  const loopCounts = [12, 10, 10, 10, 10, 6, 6]; // sum = 64
  const kindPattern: VehicleKind[] = ['sedan', 'suv', 'sedan', 'shuttle_van', 'bus', 'sedan', 'suv', 'patrol'];

  let globalIdx = 0;
  for (let loopIdx = 0; loopIdx < plan.trafficLoops.length; loopIdx++) {
    const loop = plan.trafficLoops[loopIdx];
    const count = loopCounts[loopIdx] ?? 6;
    for (let slot = 0; slot < count; slot++) {
      const kind =
        loop.isCoastalEvacRoute && slot === 0
          ? 'shuttle_van'
          : kindPattern[(loopIdx * 3 + slot) % kindPattern.length];
      const baseSpeed =
        kind === 'bus'
          ? 9.6 + seededFrac(globalIdx * 7) * 1.4
          : kind === 'shuttle_van'
            ? 10.6 + seededFrac(globalIdx * 11) * 1.6
            : kind === 'patrol'
              ? 13.0 + seededFrac(globalIdx * 13) * 1.5
              : 11.4 + seededFrac(globalIdx * 17) * 2.4;

      const dist = ((slot + 0.15) / count) * loop.totalLengthM;
      // Right-hand lane strictly inside asphalt on even the narrowest 9.2m street (halfW=4.6m, sedan halfW=0.9m)
      const laneOffsetM = 2.05;
      const pose = sampleLoopPoint(loop, dist);
      const nx = -Math.sin(pose.headingRad) * laneOffsetM;
      const nz = Math.cos(pose.headingRad) * laneOffsetM;

      const bodyHex =
        kind === 'bus'
          ? '#0284C7'
          : kind === 'patrol'
            ? '#1D4ED8'
            : kind === 'shuttle_van'
              ? slot % 2 === 0
                ? '#F59E0B'
                : '#10B981'
              : VEHICLE_COLORS[globalIdx % VEHICLE_COLORS.length];

      out.push({
        id: `npc-veh-${globalIdx}`,
        kind,
        loopId: loop.id,
        homeLoopId: loop.id,
        detoured: false,
        distanceM: dist,
        laneOffsetM,
        x: pose.x + nx,
        y: pose.y,
        z: pose.z + nz,
        headingRad: pose.headingRad,
        slopePitchRad: pose.slopePitchRad,
        speedMps: baseSpeed,
        baseSpeedMps: baseSpeed,
        wheelPhase: globalIdx * 0.7,
        behavior: 'driving',
        braking: false,
        hazardLights: false,
        bodyHex,
      });
      globalIdx++;
    }
  }

  return out;
}

export function createInitialWorldLife(scenario: ScenarioDefinition): WorldLifeState {
  const plan = generateWorldInfrastructure(scenario);
  const cache = getGraphCache(plan, scenario);
  const pedestrians = buildPedestrians(plan, cache, scenario);
  const vehicles = buildVehicles(plan);
  const trafficSignals = buildTrafficSignals(cache, 0, false);

  return {
    pedestrians,
    vehicles,
    trafficSignals,
    evacuationActive: false,
    totalNpcCount: pedestrians.length + vehicles.length,
    activeYieldEvents: 0,
    blockedRoadCount: 0,
    reroutedVehicleCount: 0,
    floodedRoadCount: 0,
    shelteredCount: 0,
    evacuatingCount: 0,
    coastalSurgeM: 0,
  };
}

function chooseNextSegment(
  currentNodeId: string,
  prevSegId: string,
  adj: PedestrianGraphSegment[],
  nodeMap: Map<string, PedestrianGraphNode>,
  signalMap: Map<string, TrafficSignalState>,
  evacuating: boolean,
  shelter: EvacuationShelterSpec | undefined,
  seed: number
): PedestrianGraphSegment | null {
  if (adj.length === 0) return null;
  if (adj.length === 1) return adj[0];

  const candidates = adj.filter((s) => s.id !== prevSegId);
  const pool = candidates.length > 0 ? candidates : adj;

  if (evacuating && shelter) {
    let bestSeg = pool[0];
    let bestDist = Infinity;
    for (const seg of pool) {
      const nextId = seg.aId === currentNodeId ? seg.bId : seg.aId;
      const nextNode = nodeMap.get(nextId);
      if (!nextNode) continue;
      const d = Math.hypot(nextNode.x - shelter.x, nextNode.z - shelter.z);
      if (d < bestDist) {
        bestDist = d;
        bestSeg = seg;
      }
    }
    return bestSeg;
  }

  // Prefer green-signal crosswalks or continuing along sidewalks instead of waiting unnecessarily
  const preferred = pool.filter((seg) => {
    if (seg.kind !== 'crosswalk' || !seg.intersectionId || !seg.phaseAxis) return true;
    const sig = signalMap.get(seg.intersectionId);
    if (!sig) return true;
    return seg.phaseAxis === 'ns' ? sig.pedNsGo : sig.pedEwGo;
  });

  if (preferred.length > 0) {
    return preferred[Math.floor(seededFrac(seed) * preferred.length) % preferred.length];
  }
  return pool[Math.floor(seededFrac(seed) * pool.length) % pool.length];
}

function findClosestLoopDistance(
  loop: TrafficLoopSpec,
  x: number,
  z: number
): { distM: number; minSepM: number } {
  let bestSep = Infinity;
  let bestDist = 0;
  for (let i = 0; i < loop.waypoints.length - 1; i++) {
    const a = loop.waypoints[i];
    const b = loop.waypoints[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-4) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const sep = Math.hypot(x - px, z - pz);
    if (sep < bestSep) {
      bestSep = sep;
      const segLen = (loop.cumulativeLengths[i + 1] ?? 0) - (loop.cumulativeLengths[i] ?? 0);
      bestDist = (loop.cumulativeLengths[i] ?? 0) + segLen * t;
    }
  }
  return { distM: bestDist, minSepM: bestSep };
}

export function computeRoadFloodDepthM(
  hit: Pick<RoadHitInfo, 'x' | 'y' | 'z' | 'kind' | 'isBridge'>,
  floodWaterRiseM: number,
  landslideActive: boolean,
  hydrologicalMode: HydrologicalScenarioId | string,
  weatherPreset: string,
  scenario: ScenarioDefinition
): number {
  if (hit.isBridge) return 0;
  const surgeM = computeCoastalSurgeM(floodWaterRiseM, landslideActive, hydrologicalMode, weatherPreset);
  const w = sampleHydrologyWaterAt(hit.x, hit.z, scenario);
  const waterDepth = w.kind !== null ? Math.max(0, w.surfaceY + floodWaterRiseM - hit.y) : 0;
  const coastalDepth =
    hit.kind === 'coastal_boulevard' && surgeM > 0.05
      ? Math.max(0, surgeM - Math.max(0, hit.y - 1.15))
      : 0;
  const stormPooling =
    weatherPreset === 'storm' && hit.kind !== 'coastal_boulevard'
      ? Math.max(0, (floodWaterRiseM * 0.08 + 0.06) - Math.max(0, hit.y - 26) * 0.005)
      : 0;
  return Number(Math.max(waterDepth, coastalDepth, stormPooling).toFixed(2));
}

const LOOP_DETOUR_OPTIONS: Record<string, string[]> = {
  'loop-north-town': ['loop-north-east'],
  'loop-north-east': ['loop-north-town'],
  'loop-south-town': ['loop-south-east'],
  'loop-south-east': ['loop-south-town'],
  'loop-north-coast': ['loop-north-east'],
  'loop-south-coast': ['loop-south-east'],
};

export function stepWorldLife(
  state: WorldLifeState,
  scenario: ScenarioDefinition,
  _config: MissionConfig,
  timeS: number,
  dt: number,
  floodWaterRiseM: number,
  landslideActive: boolean,
  hydrologicalMode: HydrologicalScenarioId,
  hazards: WorldHazardZone[] = [],
  roadblocks: RoadblockSpec[] = [],
  manualEvacuation = false,
  weatherPreset = 'clear'
): WorldLifeState {
  if (dt <= 0) return state;

  const plan = generateWorldInfrastructure(scenario);
  const cache = getGraphCache(plan, scenario);
  const islands = getCoastalIslands(scenario.id);
  const coastalSurgeM = computeCoastalSurgeM(
    floodWaterRiseM,
    landslideActive,
    hydrologicalMode,
    weatherPreset
  );
  const evacuationActive =
    manualEvacuation ||
    floodWaterRiseM > 0.35 ||
    landslideActive ||
    coastalSurgeM > 0.75 ||
    hydrologicalMode === 'monsoon' ||
    hydrologicalMode === 'landslide' ||
    hydrologicalMode === 'tsunami';

  const trafficSignals = buildTrafficSignals(cache, timeS, evacuationActive);
  const signalMap = new Map<string, TrafficSignalState>();
  for (const s of trafficSignals) signalMap.set(s.intersectionId, s);

  const occupiedCrosswalks = new Set<string>();
  let activeYieldEvents = 0;
  let blockedRoadCount = 0;
  let reroutedVehicleCount = 0;
  let shelteredCount = 0;
  let evacuatingCount = 0;

  const pedestrians = state.pedestrians.map((npc, idx) => {
    const w = sampleHydrologyWaterAt(npc.x, npc.z, scenario);
    const localFlooded =
      (w.kind !== null && w.surfaceY + floodWaterRiseM > npc.y - 0.15) ||
      ((npc.zone === 'north_beach' || npc.zone === 'south_beach') && coastalSurgeM > Math.max(0.4, npc.y - 1.2));
    const isTourist = npc.role === 'tourist';
    const evacuating = evacuationActive || localFlooded;

    let seg = cache.segMap.get(npc.segmentId);
    let segmentId = npc.segmentId;
    let segmentT = npc.segmentT;
    let direction = npc.direction;
    let pauseTimerS = npc.pauseTimerS;
    let nx = npc.x;
    let nz = npc.z;
    let headingRad = npc.headingRad;
    let speedMps = 0;
    let walkPhase = npc.walkPhase;
    let behavior: PedestrianBehaviorState = npc.behavior;
    let targetX = npc.targetX;
    let targetZ = npc.targetZ;

    // 1. Coastal & island tourist direct uphill evacuation away from rising surge
    if (evacuating && isTourist) {
      pauseTimerS = 0;
      if (npc.zone === 'island_main' || npc.zone === 'island_north') {
        const isl = npc.zone === 'island_main' ? islands[0] : islands[1];
        if (isl) {
          targetX = isl.x + Math.cos(idx * 1.1) * 18;
          targetZ = isl.z + Math.sin(idx * 1.1) * 18;
        }
      } else {
        const shelter = cache.shelterByZone.get(
          npc.zone === 'north_beach' ? 'north_town' : 'south_town'
        );
        targetX = Math.min(npc.homeX - 95, shelter ? Math.max(shelter.x, 380) : 410);
        targetZ = npc.homeZ;
      }

      const dx = targetX - npc.x;
      const dz = targetZ - npc.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.5) {
        behavior = 'evacuating';
        evacuatingCount++;
        speedMps = npc.baseSpeedMps * 2.45;
        const step = Math.min(dist, speedMps * dt);
        nx = npc.x + (dx / dist) * step;
        nz = npc.z + (dz / dist) * step;
        headingRad = Math.atan2(dz, dx);
        walkPhase += speedMps * dt * 4.4;
      } else {
        behavior = 'sheltered';
        shelteredCount++;
        speedMps = 0;
      }

      const ny = Math.max(0.5, sampleMacroTerrainMeshY(nx, nz, scenario).y + SOIL_BELOW_ASPHALT_M);
      return {
        ...npc,
        behavior,
        x: nx,
        y: ny,
        z: nz,
        targetX,
        targetZ,
        headingRad,
        speedMps,
        walkPhase,
        pauseTimerS,
        evacuating: true,
        activityTimerS: 0,
      };
    }

    // 1b. Active realistic multi-activity states when NOT evacuating (swim, sunbathe, shade rest, tea/dining, building entry/inside/exit, forest hike)
    if (
      !evacuating &&
      (npc.behavior === 'swimming' ||
        npc.behavior === 'sunbathing' ||
        npc.behavior === 'resting_shade' ||
        npc.behavior === 'dining_tea' ||
        npc.behavior === 'entering_building' ||
        npc.behavior === 'inside_building' ||
        npc.behavior === 'exiting_building' ||
        npc.behavior === 'hiking_forest')
    ) {
      let timer = (npc.activityTimerS ?? 10) - dt;
      let ax = npc.activityTargetX ?? npc.x;
      let az = npc.activityTargetZ ?? npc.z;
      let ay = npc.activityTargetY ?? npc.y;
      let aYaw = npc.activityYawRad ?? npc.headingRad;
      let aId = npc.activityAnchorId;

      if (npc.behavior === 'swimming') {
        const orbitAng = timeS * 0.35 + idx * 1.1;
        nx = ax + Math.cos(orbitAng) * 5.2;
        nz = az + Math.sin(orbitAng) * 3.8;
        const w = sampleHydrologyWaterAt(nx, nz, scenario);
        const bedY = sampleMacroTerrainMeshY(nx, nz, scenario).y + SOIL_BELOW_ASPHALT_M;
        const surfY = w.kind !== null ? w.surfaceY + floodWaterRiseM : ay;
        const ny = Math.max(0.5, bedY, surfY - 0.14);
        headingRad = Math.atan2(Math.cos(orbitAng) * 3.8, -Math.sin(orbitAng) * 5.2);
        speedMps = npc.baseSpeedMps * 0.72;
        walkPhase += dt * 4.6;
        if (timer <= 0) {
          behavior = 'walking';
          timer = 0;
        }
        return {
          ...npc,
          behavior,
          x: nx, y: ny, z: nz,
          headingRad, speedMps, walkPhase,
          evacuating: false,
          activityTimerS: timer,
        };
      }

      if (npc.behavior === 'sunbathing' || npc.behavior === 'resting_shade' || npc.behavior === 'dining_tea') {
        const soilY = sampleMacroTerrainMeshY(ax, az, scenario).y + SOIL_BELOW_ASPHALT_M;
        const ny = Math.max(ay, soilY + 0.06);
        if (timer <= 0) {
          // Tourists naturally rotate between swim, sunbathe, shade, tea, and boardwalk stroll
          if (isTourist) {
            const roll = seededFrac(idx * 31 + Math.floor(timeS * 0.3));
            const nextList =
              roll < 0.3 ? cache.swimAnchors.get(npc.zone)
              : roll < 0.55 ? cache.shadeAnchors.get(npc.zone)
              : roll < 0.8 ? cache.teaAnchors.get(npc.zone)
              : cache.sunbathAnchors.get(npc.zone);
            const nextBehavior: PedestrianBehaviorState =
              roll < 0.3 ? 'swimming'
              : roll < 0.55 ? 'resting_shade'
              : roll < 0.8 ? 'dining_tea'
              : 'sunbathing';
            if (nextList && nextList.length > 0) {
              const na = nextList[(idx + Math.floor(timeS)) % nextList.length];
              return {
                ...npc,
                behavior: nextBehavior,
                x: na.x, y: na.y, z: na.z,
                headingRad: na.yawRad,
                speedMps: nextBehavior === 'swimming' ? npc.baseSpeedMps * 0.72 : 0,
                evacuating: false,
                activityTargetX: na.x, activityTargetY: na.y, activityTargetZ: na.z,
                activityYawRad: na.yawRad, activityAnchorId: na.id,
                activityTimerS: 14 + seededFrac(idx * 17 + timeS) * 16,
              };
            }
          }
          return {
            ...npc,
            behavior: 'walking' as PedestrianBehaviorState,
            speedMps: npc.baseSpeedMps,
            evacuating: false,
            activityTimerS: 0,
          };
        }
        return {
          ...npc,
          behavior: npc.behavior,
          x: ax, y: ny, z: az,
          headingRad: aYaw,
          speedMps: 0,
          evacuating: false,
          activityTimerS: timer,
        };
      }

      if (npc.behavior === 'entering_building') {
        const dx = ax - npc.x;
        const dz = az - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.8) {
          speedMps = npc.baseSpeedMps * 0.9;
          const step = Math.min(dist, speedMps * dt);
          nx = npc.x + (dx / dist) * step;
          nz = npc.z + (dz / dist) * step;
          headingRad = Math.atan2(dz, dx);
          walkPhase += speedMps * dt * 3.8;
        } else {
          behavior = 'inside_building';
          timer = 7 + seededFrac(idx * 41 + Math.floor(timeS)) * 9;
          speedMps = 0;
        }
        const ny = Math.max(ay, sampleMacroTerrainMeshY(nx, nz, scenario).y + SOIL_BELOW_ASPHALT_M + 0.06);
        return {
          ...npc,
          behavior,
          x: nx, y: ny, z: nz,
          headingRad, speedMps, walkPhase,
          evacuating: false,
          activityTimerS: timer,
        };
      }

      if (npc.behavior === 'inside_building') {
        if (timer <= 0) {
          behavior = 'exiting_building';
          timer = 2.0;
          speedMps = npc.baseSpeedMps * 0.85;
        }
        return {
          ...npc,
          behavior,
          x: ax, y: ay, z: az,
          speedMps: behavior === 'exiting_building' ? npc.baseSpeedMps * 0.85 : 0,
          evacuating: false,
          activityTimerS: timer,
        };
      }

      if (npc.behavior === 'exiting_building') {
        const exitX = ax + Math.sin(aYaw) * 2.2;
        const exitZ = az + Math.cos(aYaw) * 2.2;
        nx = exitX;
        nz = exitZ;
        if (timer <= 0) {
          behavior = 'walking';
        }
        const ny = Math.max(ay, sampleMacroTerrainMeshY(nx, nz, scenario).y + SOIL_BELOW_ASPHALT_M + 0.06);
        return {
          ...npc,
          behavior,
          x: nx, y: ny, z: nz,
          headingRad: aYaw,
          speedMps: npc.baseSpeedMps,
          walkPhase: walkPhase + dt * 3.5,
          evacuating: false,
          activityTimerS: timer,
        };
      }

      if (npc.behavior === 'hiking_forest') {
        const trails = cache.forestTrails.get(npc.zone) ?? [];
        const dx = ax - npc.x;
        const dz = az - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.8) {
          speedMps = npc.baseSpeedMps * 0.96;
          const step = Math.min(dist, speedMps * dt);
          nx = npc.x + (dx / dist) * step;
          nz = npc.z + (dz / dist) * step;
          headingRad = Math.atan2(dz, dx);
          walkPhase += speedMps * dt * 3.8;
        } else if (trails.length > 0) {
          const nextIdx = (Number(aId ?? 0) + 1) % trails.length;
          const nextPt = trails[nextIdx];
          ax = nextPt.x;
          ay = nextPt.y;
          az = nextPt.z;
          aId = String(nextIdx);
          headingRad = Math.atan2(az - npc.z, ax - npc.x);
        }
        const ny = Math.max(0.6, sampleMacroTerrainMeshY(nx, nz, scenario).y + SOIL_BELOW_ASPHALT_M + 0.08);
        if (timer <= 0) {
          behavior = 'walking';
        }
        return {
          ...npc,
          behavior,
          x: nx, y: ny, z: nz,
          headingRad, speedMps, walkPhase,
          evacuating: false,
          activityTargetX: ax, activityTargetY: ay, activityTargetZ: az,
          activityAnchorId: aId,
          activityTimerS: timer,
        };
      }
    }

    // 2. Town residents (and non-evacuating beach/island tourists) strictly follow the infrastructure graph
    if (seg) {
      const shelter = npc.zone === 'north_town'
        ? cache.shelterByZone.get('north_town')
        : cache.shelterByZone.get('south_town');

      if (evacuating && shelter && Math.hypot(npc.x - shelter.x, npc.z - shelter.z) <= shelter.radiusM) {
        behavior = 'sheltered';
        shelteredCount++;
        speedMps = 0;
        const ny = samplePedestrianGroundY(nx, nz, seg, segmentT, cache.nodeMap, scenario);
        return {
          ...npc,
          behavior,
          speedMps: 0,
          evacuating: true,
          y: ny,
        };
      }

      if (!evacuating && pauseTimerS > 0) {
        pauseTimerS = Math.max(0, pauseTimerS - dt);
        behavior = npc.behavior === 'waiting_bus' ? 'waiting_bus' : 'walking';
        if (seg.kind === 'crosswalk' && seg.crosswalkId) {
          occupiedCrosswalks.add(seg.crosswalkId);
        }
      } else {
        if (npc.behavior === 'waiting_crosswalk' && seg.kind === 'crosswalk' && seg.intersectionId && seg.phaseAxis) {
          const sig = signalMap.get(seg.intersectionId);
          const pedGo = !sig || evacuating || (seg.phaseAxis === 'ns' ? sig.pedNsGo : sig.pedEwGo);
          if (!pedGo) {
            behavior = 'waiting_crosswalk';
            speedMps = 0;
            activeYieldEvents++;
            const pose = sampleSegmentPose(seg, segmentT, direction, npc.laneOffsetM, cache.nodeMap);
            nx = pose.x;
            nz = pose.z;
            headingRad = pose.headingRad;
            const ny = samplePedestrianGroundY(nx, nz, seg, segmentT, cache.nodeMap, scenario);
            return {
              ...npc,
              behavior,
              x: nx,
              y: ny,
              z: nz,
              headingRad,
              speedMps: 0,
              pauseTimerS: 0,
              evacuating,
            };
          }
          behavior = evacuating ? 'evacuating' : 'crossing';
        }

        speedMps = evacuating
          ? npc.baseSpeedMps * 2.05
          : seg.kind === 'crosswalk'
            ? npc.baseSpeedMps * 1.18
            : npc.baseSpeedMps;
        const deltaT = (speedMps * dt) / Math.max(1.0, seg.lengthM);
        segmentT += deltaT * direction;

        if (seg.kind === 'crosswalk' && seg.crosswalkId) {
          occupiedCrosswalks.add(seg.crosswalkId);
        }

        if (segmentT >= 1 || segmentT <= 0) {
          const reachedNodeId = segmentT >= 1 ? seg.bId : seg.aId;
          segmentT = segmentT >= 1 ? 1 : 0;

          const adj = cache.adjByNode.get(reachedNodeId) ?? [];
          const nextSeg = chooseNextSegment(
            reachedNodeId,
            seg.id,
            adj,
            cache.nodeMap,
            signalMap,
            evacuating,
            shelter,
            idx * 37 + Math.floor(timeS * 0.7) * 13
          );

          if (nextSeg) {
            seg = nextSeg;
            segmentId = nextSeg.id;
            const enterFromA = nextSeg.aId === reachedNodeId;
            segmentT = enterFromA ? 0.01 : 0.99;
            direction = enterFromA ? 1 : -1;

            if (nextSeg.kind === 'crosswalk' && nextSeg.intersectionId && nextSeg.phaseAxis) {
              const sig = signalMap.get(nextSeg.intersectionId);
              const pedGo = !sig || evacuating || (nextSeg.phaseAxis === 'ns' ? sig.pedNsGo : sig.pedEwGo);
              if (!pedGo) {
                behavior = 'waiting_crosswalk';
                speedMps = 0;
                activeYieldEvents++;
              } else {
                behavior = evacuating ? 'evacuating' : 'crossing';
                if (nextSeg.crosswalkId) occupiedCrosswalks.add(nextSeg.crosswalkId);
              }
            } else {
              behavior = evacuating ? 'evacuating' : 'walking';
              if (!evacuating && cache.busStopNodeIds.has(reachedNodeId) && seededFrac(idx * 17 + Math.floor(timeS * 0.2)) < 0.22) {
                behavior = 'waiting_bus';
                pauseTimerS = 2.6;
                speedMps = 0;
              }
            }
          } else {
            direction = direction === 1 ? -1 : 1;
            behavior = evacuating ? 'evacuating' : 'walking';
          }
        } else {
          behavior = evacuating
            ? 'evacuating'
            : seg.kind === 'crosswalk'
              ? 'crossing'
              : 'walking';
        }

        const pose = sampleSegmentPose(seg, segmentT, direction, npc.laneOffsetM, cache.nodeMap);
        nx = pose.x;
        nz = pose.z;
        headingRad = pose.headingRad;
        const endNode = cache.nodeMap.get(direction === 1 ? seg.bId : seg.aId);
        targetX = endNode?.x ?? nx;
        targetZ = endNode?.z ?? nz;
        if (speedMps > 0.1) {
          walkPhase += speedMps * dt * 3.9;
        }
      }
    }

    if (behavior === 'evacuating') evacuatingCount++;

    const ny = samplePedestrianGroundY(nx, nz, seg, segmentT, cache.nodeMap, scenario);
    return {
      ...npc,
      behavior,
      segmentId,
      segmentT,
      direction,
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

  // Check bridge closure & flooded road segments
  const bSpec = plan.bridgeSpec;
  const bridgeBlocked = roadblocks.some(
    (rb) =>
      rb.roadId === 'road-valley-bridge' ||
      rb.isBridge ||
      (Math.abs(rb.x - bSpec.bridgeX) < 16 && rb.z >= bSpec.northEndZ && rb.z <= bSpec.southEndZ)
  );

  let floodedRoadCount = 0;
  for (let r = 0; r < plan.roads.length; r++) {
    const road = plan.roads[r];
    if (road.isBridge) continue;
    let roadWetFlooded = false;
    for (let pi = 0; pi < road.points.length; pi += 3) {
      const pt = road.points[pi];
      const w = sampleHydrologyWaterAt(pt.x, pt.z, scenario);
      const riverHit = w.kind !== null && w.surfaceY + floodWaterRiseM > pt.y + 0.12;
      const coastHit = road.kind === 'coastal_boulevard' && coastalSurgeM > Math.max(0.25, pt.y - 1.1);
      if (riverHit || coastHit) {
        roadWetFlooded = true;
        break;
      }
    }
    if (roadWetFlooded) floodedRoadCount++;
  }

  // 3. Vehicles strictly bound to traffic loops, obeying car-following, signals, crosswalks, roadblocks & dynamic detours
  const vehiclesByLoop = new Map<string, VehicleNpcState[]>();
  for (const v of state.vehicles) {
    const arr = vehiclesByLoop.get(v.loopId);
    if (arr) arr.push(v);
    else vehiclesByLoop.set(v.loopId, [v]);
  }

  const isPointBlocked = (px: number, pz: number, py: number, loopIsCoastal: boolean): boolean => {
    const w = sampleHydrologyWaterAt(px, pz, scenario);
    if (w.kind !== null && w.surfaceY + floodWaterRiseM > py + 0.15) return true;
    if (loopIsCoastal && coastalSurgeM > Math.max(0.3, py - 1.05)) return true;
    for (let h = 0; h < hazards.length; h++) {
      const hz = hazards[h];
      if (Math.hypot(px - hz.x, pz - hz.z) <= hz.radiusM + 10) return true;
    }
    for (let r = 0; r < roadblocks.length; r++) {
      const rb = roadblocks[r];
      if (Math.hypot(px - rb.x, pz - rb.z) <= rb.radiusM + 8) return true;
    }
    return false;
  };

  const vehicles = state.vehicles.map((veh) => {
    const homeLoopId = veh.homeLoopId ?? veh.loopId;
    let activeLoopId = veh.loopId;
    let activeDistM = veh.distanceM;
    let detoured = Boolean(veh.detoured);

    let loop = cache.loopMap.get(activeLoopId);
    if (!loop) return veh;

    // Smart dynamic detour when bridge is closed or an intersection bypass is available
    if (homeLoopId === 'loop-valley-grand' && bridgeBlocked && activeLoopId === 'loop-valley-grand') {
      const approachingBridgeSpan =
        Math.abs(veh.x - bSpec.bridgeX) < 42 &&
        veh.z >= bSpec.northEndZ - 30 &&
        veh.z <= bSpec.southEndZ + 30;
      const rightAtBarricade = roadblocks.some(
        (rb) => Math.hypot(veh.x - rb.x, veh.z - rb.z) <= rb.radiusM + 16
      );
      if (approachingBridgeSpan && !rightAtBarricade) {
        const bypassId = veh.z < bSpec.midZ ? 'loop-north-town' : 'loop-south-town';
        const bypassLoop = cache.loopMap.get(bypassId);
        if (bypassLoop) {
          const match = findClosestLoopDistance(bypassLoop, veh.x, veh.z);
          if (match.minSepM < 45) {
            activeLoopId = bypassId;
            activeDistM = match.distM;
            loop = bypassLoop;
            detoured = true;
          }
        }
      }
    } else if (detoured && homeLoopId === 'loop-valley-grand' && !bridgeBlocked) {
      // Bridge reopened: return seamlessly onto grand bridge loop when passing bridge junction
      const homeLoop = cache.loopMap.get(homeLoopId);
      if (homeLoop) {
        const match = findClosestLoopDistance(homeLoop, veh.x, veh.z);
        if (match.minSepM < 18) {
          activeLoopId = homeLoopId;
          activeDistM = match.distM;
          loop = homeLoop;
          detoured = false;
        }
      }
    }

    const totalLen = loop.totalLengthM;
    const peers = vehiclesByLoop.get(activeLoopId) ?? [];

    let minGapM = Infinity;
    for (let i = 0; i < peers.length; i++) {
      const peer = peers[i];
      if (peer.id === veh.id) continue;
      let gap = peer.distanceM - activeDistM;
      if (gap < 0) gap += totalLen;
      if (gap > 0.1 && gap < minGapM) {
        minGapM = gap;
      }
    }

    const desiredMult =
      evacuationActive && loop.isCoastalEvacRoute
        ? 1.38
        : evacuationActive || veh.kind === 'patrol'
          ? 1.18
          : 1.0;
    const cruiseSpeed = veh.baseSpeedMps * desiredMult;
    let targetSpeed = cruiseSpeed;
    let behavior: VehicleBehaviorState = detoured
      ? 'rerouting'
      : evacuationActive
        ? 'evacuating'
        : 'driving';

    if (minGapM < 10.5) {
      targetSpeed = 0;
      behavior = 'yielding_vehicle';
      activeYieldEvents++;
    } else if (minGapM < 24) {
      const f = (minGapM - 10.5) / 13.5;
      targetSpeed = Math.min(targetSpeed, cruiseSpeed * f);
      behavior = 'yielding_vehicle';
    }

    for (let sIdx = 0; sIdx < loop.intersectionStops.length; sIdx++) {
      const stop = loop.intersectionStops[sIdx];
      let distAhead = stop.distanceM - activeDistM;
      if (distAhead < 0) distAhead += totalLen;
      if (distAhead > 34) continue;

      if (stop.crosswalkId && occupiedCrosswalks.has(stop.crosswalkId)) {
        const cwLimit = distAhead <= 14 ? 0 : cruiseSpeed * ((distAhead - 14) / 20);
        if (cwLimit < targetSpeed) {
          targetSpeed = cwLimit;
          behavior = 'yielding_ped';
          activeYieldEvents++;
        }
      }

      const sig = signalMap.get(stop.intersectionId);
      if (sig) {
        const aspect = stop.travelAxis === 'ns' ? sig.nsAspect : sig.ewAspect;
        if (aspect === 'red' || aspect === 'yellow') {
          const lightLimit = distAhead <= 11 ? 0 : cruiseSpeed * ((distAhead - 11) / 23);
          if (lightLimit < targetSpeed) {
            targetSpeed = lightLimit;
            behavior = 'yielding_light';
            if (distAhead <= 16) activeYieldEvents++;
          }
        }
      }
    }

    // Roadblock / coastal inundation look-ahead & alternate town loop diversion
    const ahead12 = sampleLoopPoint(loop, activeDistM + 10);
    const ahead44 = sampleLoopPoint(loop, activeDistM + 44);
    const closeBlocked = isPointBlocked(ahead12.x, ahead12.z, ahead12.y, loop.isCoastalEvacRoute);
    const midBlocked =
      closeBlocked || isPointBlocked(ahead44.x, ahead44.z, ahead44.y, loop.isCoastalEvacRoute);

    if (midBlocked && !closeBlocked) {
      const altIds = LOOP_DETOUR_OPTIONS[activeLoopId];
      if (altIds) {
        for (const altId of altIds) {
          const altLoop = cache.loopMap.get(altId);
          if (!altLoop) continue;
          const match = findClosestLoopDistance(altLoop, veh.x, veh.z);
          if (match.minSepM < 28) {
            const altAhead = sampleLoopPoint(altLoop, match.distM + 22);
            if (!isPointBlocked(altAhead.x, altAhead.z, altAhead.y, altLoop.isCoastalEvacRoute)) {
              activeLoopId = altId;
              activeDistM = match.distM;
              loop = altLoop;
              detoured = true;
              behavior = 'rerouting';
              break;
            }
          }
        }
      }
    }

    if (closeBlocked) {
      targetSpeed = 0;
      behavior = 'blocked_hazard';
      blockedRoadCount++;
    }

    if (detoured) {
      reroutedVehicleCount++;
    }

    const activeTotalLen = loop.totalLengthM;
    const braking = targetSpeed < veh.speedMps - 0.45 || targetSpeed <= 0.08;
    const decelRate = braking ? 5.2 : 2.6;
    const accelAlpha = 1 - Math.exp(-Math.max(0, dt) * decelRate);
    const speedMps = Math.max(0, veh.speedMps + (targetSpeed - veh.speedMps) * accelAlpha);
    let nextDist = (activeDistM + speedMps * dt) % activeTotalLen;
    if (nextDist < 0) nextDist += activeTotalLen;

    const pose = sampleLoopPoint(loop, nextDist);
    const nx = pose.x - Math.sin(pose.headingRad) * veh.laneOffsetM;
    const nz = pose.z + Math.cos(pose.headingRad) * veh.laneOffsetM;

    return {
      ...veh,
      loopId: activeLoopId,
      homeLoopId,
      detoured,
      distanceM: nextDist,
      x: nx,
      y: pose.y,
      z: nz,
      headingRad: pose.headingRad,
      slopePitchRad: pose.slopePitchRad,
      speedMps,
      wheelPhase: veh.wheelPhase + speedMps * dt * 2.4,
      behavior,
      braking,
      hazardLights: evacuationActive || behavior === 'blocked_hazard',
    };
  });

  return {
    pedestrians,
    vehicles,
    trafficSignals,
    evacuationActive,
    totalNpcCount: pedestrians.length + vehicles.length,
    activeYieldEvents,
    blockedRoadCount,
    reroutedVehicleCount,
    floodedRoadCount,
    shelteredCount,
    evacuatingCount,
    coastalSurgeM,
  };
}
