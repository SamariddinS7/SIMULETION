import {
  getCoastalIslands,
  macroCoastlineX,
  macroRiverCenterZ,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from './hydrology';
import { ScenarioDefinition, ScenarioId, Vec2 } from './types';

export type BuildingKind =
  | 'apartment_mid'
  | 'apartment_tall'
  | 'shop_corner'
  | 'market_hall'
  | 'park_pavilion'
  | 'civic_center';

export type CoastalFacilityKind =
  | 'boardwalk_deck'
  | 'beach_cafe'
  | 'beach_shop'
  | 'lifeguard_tower'
  | 'umbrella_set'
  | 'tourist_pier'
  | 'island_deck';

export interface RoadNode {
  x: number;
  y: number;
  z: number;
}

export interface RoadPolylineSpec {
  id: string;
  kind: 'town_avenue' | 'town_street' | 'valley_bridge' | 'coastal_boulevard' | 'island_path';
  widthM: number;
  lanes: number;
  points: RoadNode[];
  isBridge?: boolean;
  bridgeDeckY?: number;
  totalLengthM: number;
  cumulativeLengths: number[];
}

export interface TrafficLoopSpec {
  id: string;
  label: string;
  kind: 'valley_grand_loop' | 'north_town_loop' | 'south_town_loop' | 'north_coast_shuttle' | 'south_coast_shuttle';
  waypoints: RoadNode[];
  cumulativeLengths: number[];
  totalLengthM: number;
  isCoastalEvacRoute: boolean;
}

export interface BuildingLotSpec {
  id: string;
  district: 'north_town' | 'south_town';
  kind: BuildingKind;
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
  yawRad: number;
  kind: 'town' | 'coast';
}

export interface WorldInfrastructurePlan {
  scenarioId: ScenarioId;
  roads: RoadPolylineSpec[];
  trafficLoops: TrafficLoopSpec[];
  buildings: BuildingLotSpec[];
  parks: ParkPlazaSpec[];
  coastalFacilities: CoastalFacilitySpec[];
  streetLamps: StreetLampSpec[];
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

const INFRA_CACHE = new Map<ScenarioId, WorldInfrastructurePlan>();

const FACADE_PALETTE = ['#E6DFD3', '#D9CFC1', '#DCE3E8', '#E9DDD0', '#C9D2D9', '#E0D6C8'];
const ROOF_PALETTE = ['#2C3540', '#39414C', '#7C4D3B', '#48525E'];
const ACCENT_PALETTE = ['#2B7A8C', '#C86D44', '#3D7A5A', '#D99B26'];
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

// Find dry beach elevation right behind coastal waterline along mainland Z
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

function subdivideRoad(
  id: string,
  kind: RoadPolylineSpec['kind'],
  widthM: number,
  lanes: number,
  anchors: Vec2[],
  scenario: ScenarioDefinition,
  stepM = 18,
  bridgeOpts?: { deckY: number; bridgeStartZ: number; bridgeEndZ: number }
): RoadPolylineSpec {
  const nodes: RoadNode[] = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / stepM));
    for (let s = 0; s <= steps; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      let y = sampleDryGround(x, z, scenario);

      if (bridgeOpts) {
        const spanHalf = (bridgeOpts.bridgeEndZ - bridgeOpts.bridgeStartZ) * 0.5;
        const midZ = (bridgeOpts.bridgeStartZ + bridgeOpts.bridgeEndZ) * 0.5;
        const u = Math.min(1, Math.abs(z - midZ) / Math.max(1, spanHalf));
        if (u < 1) {
          const archSmooth = 0.5 * (1 + Math.cos(u * Math.PI));
          y = Math.max(y, y * (1 - archSmooth) + bridgeOpts.deckY * archSmooth);
        }
      }
      nodes.push({ x, y, z });
    }
  }
  const { cumulative, total } = computeCumulativeLengths(nodes);
  return {
    id,
    kind,
    widthM,
    lanes,
    points: nodes,
    isBridge: Boolean(bridgeOpts),
    bridgeDeckY: bridgeOpts?.deckY,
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
  bridgeX = -340,
  bridgeDeckY = 30
): TrafficLoopSpec {
  const closed = [...rawAnchors, rawAnchors[0]];
  const nodes: RoadNode[] = [];
  for (let i = 0; i < closed.length - 1; i++) {
    const a = closed[i];
    const b = closed[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 20));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      let y = sampleDryGround(x, z, scenario);
      if (Math.abs(x - bridgeX) < 12 && Math.abs(z) < 330) {
        const u = Math.min(1, Math.abs(z) / 330);
        const archSmooth = 0.5 * (1 + Math.cos(u * Math.PI));
        y = Math.max(y, y * (1 - archSmooth) + bridgeDeckY * archSmooth);
      }
      nodes.push({ x, y, z });
    }
  }
  nodes.push({ ...nodes[0] });
  const { cumulative, total } = computeCumulativeLengths(nodes);
  return {
    id,
    label,
    kind,
    waypoints: nodes,
    cumulativeLengths: cumulative,
    totalLengthM: total,
    isCoastalEvacRoute,
  };
}

export function generateWorldInfrastructure(
  scenario: ScenarioDefinition
): WorldInfrastructurePlan {
  const cached = INFRA_CACHE.get(scenario.id);
  if (cached) return cached;

  const czMid = macroRiverCenterZ(0, scenario.id);
  const bridgeX = -340;
  const northRoadEdgeZ = czMid - 340;
  const southRoadEdgeZ = czMid + 340;

  const northAbutY = sampleDryGround(bridgeX, northRoadEdgeZ, scenario);
  const southAbutY = sampleDryGround(bridgeX, southRoadEdgeZ, scenario);
  const bridgeDeckY = Math.max(northAbutY, southAbutY, 28) + 6;

  // Town grid X columns and Z rows (>= 325m away from river centerline on both sides)
  const colXs = [-320, -110, 100, 290];
  const northRowZs = [czMid - 340, czMid - 485, czMid - 630];
  const southRowZs = [czMid + 340, czMid + 485, czMid + 630];

  const roads: RoadPolylineSpec[] = [];

  northRowZs.forEach((z, idx) => {
    roads.push(
      subdivideRoad(
        `road-north-ave-${idx}`,
        idx === 0 ? 'town_avenue' : 'town_street',
        idx === 0 ? 12 : 9.5,
        2,
        [
          { x: colXs[0] - 20, z },
          { x: colXs[3] + 15, z },
        ],
        scenario
      )
    );
  });

  colXs.forEach((x, idx) => {
    roads.push(
      subdivideRoad(
        `road-north-st-${idx}`,
        idx === 0 || idx === 3 ? 'town_avenue' : 'town_street',
        idx === 0 ? 12 : 9.5,
        2,
        [
          { x, z: northRowZs[2] - 10 },
          { x, z: northRowZs[0] + 10 },
        ],
        scenario
      )
    );
  });

  southRowZs.forEach((z, idx) => {
    roads.push(
      subdivideRoad(
        `road-south-ave-${idx}`,
        idx === 0 ? 'town_avenue' : 'town_street',
        idx === 0 ? 12 : 9.5,
        2,
        [
          { x: colXs[0] - 20, z },
          { x: colXs[3] + 15, z },
        ],
        scenario
      )
    );
  });

  colXs.forEach((x, idx) => {
    roads.push(
      subdivideRoad(
        `road-south-st-${idx}`,
        idx === 0 || idx === 3 ? 'town_avenue' : 'town_street',
        idx === 0 ? 12 : 9.5,
        2,
        [
          { x, z: southRowZs[0] - 10 },
          { x, z: southRowZs[2] + 10 },
        ],
        scenario
      )
    );
  });

  roads.push(
    subdivideRoad(
      'road-valley-bridge',
      'valley_bridge',
      13,
      2,
      [
        { x: bridgeX, z: northRowZs[0] },
        { x: bridgeX, z: southRowZs[0] },
      ],
      scenario,
      14,
      {
        deckY: bridgeDeckY,
        bridgeStartZ: northRowZs[0] + 15,
        bridgeEndZ: southRowZs[0] - 15,
      }
    )
  );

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
          { x: colXs[3], z: northRowZs[1] },
          { x: 380, z: northRowZs[1] - 60 },
          nCoastEntry,
        ],
        scenario
      )
    );
    roads.push(
      subdivideRoad(
        'road-north-coastal-blvd',
        'coastal_boulevard',
        10.5,
        2,
        [...northBeachAnchors].reverse(),
        scenario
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
          { x: colXs[3], z: southRowZs[1] },
          { x: 420, z: southRowZs[1] + 80 },
          sCoastEntry,
        ],
        scenario
      )
    );
    roads.push(
      subdivideRoad(
        'road-south-coastal-blvd',
        'coastal_boulevard',
        10.5,
        2,
        southBeachAnchors,
        scenario
      )
    );
  }

  const trafficLoops: TrafficLoopSpec[] = [
    buildTrafficLoop(
      'loop-valley-grand',
      "Vodiy & Ko'prik Magistrali",
      'valley_grand_loop',
      [
        { x: bridgeX, z: northRowZs[0] },
        { x: colXs[3], z: northRowZs[0] },
        { x: colXs[3], z: northRowZs[1] },
        { x: colXs[1], z: northRowZs[1] },
        { x: colXs[1], z: northRowZs[0] },
        { x: bridgeX, z: northRowZs[0] },
        { x: bridgeX, z: southRowZs[0] },
        { x: colXs[3], z: southRowZs[0] },
        { x: colXs[3], z: southRowZs[1] },
        { x: colXs[1], z: southRowZs[1] },
        { x: colXs[1], z: southRowZs[0] },
        { x: bridgeX, z: southRowZs[0] },
      ],
      scenario,
      false,
      bridgeX,
      bridgeDeckY
    ),
    buildTrafficLoop(
      'loop-north-town',
      'Shimoliy Shahar Halqasi',
      'north_town_loop',
      [
        { x: colXs[0], z: northRowZs[0] },
        { x: colXs[2], z: northRowZs[0] },
        { x: colXs[2], z: northRowZs[2] },
        { x: colXs[0], z: northRowZs[2] },
      ],
      scenario,
      false,
      bridgeX,
      bridgeDeckY
    ),
    buildTrafficLoop(
      'loop-south-town',
      'Janubiy Shahar Halqasi',
      'south_town_loop',
      [
        { x: colXs[0], z: southRowZs[0] },
        { x: colXs[2], z: southRowZs[0] },
        { x: colXs[2], z: southRowZs[2] },
        { x: colXs[0], z: southRowZs[2] },
      ],
      scenario,
      false,
      bridgeX,
      bridgeDeckY
    ),
    buildTrafficLoop(
      'loop-north-coast',
      'Shimoliy Sohil Kurort Yo‘li',
      'north_coast_shuttle',
      [
        { x: colXs[3], z: northRowZs[1] },
        { x: 380, z: northRowZs[1] - 60 },
        ...([...northBeachAnchors].reverse()),
        { x: 380, z: northRowZs[1] - 60 },
        { x: colXs[2], z: northRowZs[1] },
        { x: colXs[2], z: northRowZs[2] },
        { x: colXs[3], z: northRowZs[2] },
      ],
      scenario,
      true,
      bridgeX,
      bridgeDeckY
    ),
    buildTrafficLoop(
      'loop-south-coast',
      'Janubiy Sohil Kurort Yo‘li',
      'south_coast_shuttle',
      [
        { x: colXs[3], z: southRowZs[1] },
        { x: 420, z: southRowZs[1] + 80 },
        ...southBeachAnchors,
        { x: 420, z: southRowZs[1] + 80 },
        { x: colXs[2], z: southRowZs[1] },
        { x: colXs[2], z: southRowZs[2] },
        { x: colXs[3], z: southRowZs[2] },
      ],
      scenario,
      true,
      bridgeX,
      bridgeDeckY
    ),
  ];

  const buildings: BuildingLotSpec[] = [];
  const parks: ParkPlazaSpec[] = [];

  const populateDistrict = (
    district: 'north_town' | 'south_town',
    rowZs: number[],
    zSign: -1 | 1
  ) => {
    let blockCounter = 0;
    for (let cx = 0; cx < colXs.length - 1; cx++) {
      const x0 = colXs[cx];
      const x1 = colXs[cx + 1];
      for (let rz = 0; rz < rowZs.length - 1; rz++) {
        const z0 = rowZs[rz];
        const z1 = rowZs[rz + 1];
        const centerX = (x0 + x1) * 0.5;
        const centerZ = (z0 + z1) * 0.5;

        if (cx === 1 && rz === 0) {
          const py = sampleDryGround(centerX, centerZ, scenario);
          parks.push({
            id: `park-${district}`,
            district,
            x: centerX,
            y: py,
            z: centerZ,
            radiusM: 46,
          });
          buildings.push({
            id: `pavilion-${district}`,
            district,
            kind: 'park_pavilion',
            x: centerX,
            y: py,
            z: centerZ,
            widthM: 14,
            depthM: 14,
            heightM: 5.8,
            floors: 1,
            yawRad: 0,
            facadeHex: '#EAE4D8',
            roofHex: '#42525E',
            accentHex: '#3D7A5A',
          });
          blockCounter++;
          continue;
        }

        const offsets: Array<{ ox: number; oz: number; yaw: number; forceShop?: boolean }> = [
          { ox: -46, oz: -34 * zSign, yaw: 0, forceShop: true },
          { ox: 46, oz: -34 * zSign, yaw: Math.PI },
          { ox: -46, oz: 34 * zSign, yaw: Math.PI * 0.5 },
          { ox: 46, oz: 34 * zSign, yaw: -Math.PI * 0.5, forceShop: rz === 0 },
        ];

        offsets.forEach((lot, lIdx) => {
          const bx = centerX + lot.ox;
          const bz = centerZ + lot.oz;
          const localCz = macroRiverCenterZ(bx, scenario.id);
          if (Math.abs(bz - localCz) < 315) return;

          const by = sampleDryGround(bx, bz, scenario);
          const seed = blockCounter * 17 + lIdx * 7 + (district === 'north_town' ? 3 : 11);

          let kind: BuildingKind = 'apartment_mid';
          let floors = 2 + (seed % 4);
          let widthM = 24 + (seed % 5) * 2.5;
          let depthM = 17 + (seed % 4) * 2.0;

          if (lot.forceShop && seed % 2 === 0) {
            kind = 'shop_corner';
            floors = 2;
            widthM = 22;
            depthM = 16;
          } else if (cx === 2 && rz === 0 && lIdx === 0) {
            kind = 'market_hall';
            floors = 2;
            widthM = 34;
            depthM = 22;
          } else if (floors >= 4) {
            kind = 'apartment_tall';
          }

          const heightM = floors * 3.8 + 1.6;
          buildings.push({
            id: `bldg-${district}-${cx}-${rz}-${lIdx}`,
            district,
            kind,
            x: bx,
            y: by,
            z: bz,
            widthM,
            depthM,
            heightM,
            floors,
            yawRad: lot.yaw,
            facadeHex: FACADE_PALETTE[seed % FACADE_PALETTE.length],
            roofHex: ROOF_PALETTE[seed % ROOF_PALETTE.length],
            accentHex: ACCENT_PALETTE[seed % ACCENT_PALETTE.length],
          });
        });

        blockCounter++;
      }
    }
  };

  populateDistrict('north_town', northRowZs, -1);
  populateDistrict('south_town', southRowZs, 1);

  const coastalFacilities: CoastalFacilitySpec[] = [];

  const populateMainlandBeach = (
    zone: 'north_beach' | 'south_beach',
    zStart: number,
    zEnd: number,
    stepZ: number
  ) => {
    let idx = 0;
    for (let z = zStart; z <= zEnd; z += stepZ) {
      const shoreX = findMainlandBeachX(z, scenario, 2.2);
      if (shoreX === null) continue;

      const promX = shoreX - 18;
      const promY = sampleDryGround(promX, z, scenario);
      const nextShoreX = findMainlandBeachX(z + stepZ, scenario, 2.2) ?? shoreX;
      const yaw = Math.atan2(nextShoreX - shoreX, stepZ);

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

      if (idx % 3 === 0) {
        const shopX = promX - 10;
        coastalFacilities.push({
          id: `shop-${zone}-${idx}`,
          zone,
          kind: idx % 6 === 0 ? 'beach_cafe' : 'beach_shop',
          x: shopX,
          y: sampleDryGround(shopX, z, scenario),
          z,
          widthM: idx % 6 === 0 ? 18 : 14,
          depthM: 12,
          heightM: 5.2,
          yawRad: yaw,
          colorHex: idx % 6 === 0 ? '#F4EFE6' : ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
        });
      }

      if (idx === 3 || idx === 9) {
        const lgX = shoreX - 7;
        coastalFacilities.push({
          id: `lifeguard-${zone}-${idx}`,
          zone,
          kind: 'lifeguard_tower',
          x: lgX,
          y: sampleDryGround(lgX, z, scenario),
          z,
          widthM: 4.5,
          depthM: 4.5,
          heightM: 7.2,
          yawRad: yaw,
          colorHex: '#F3F4F6',
        });
      }

      if (idx === 5) {
        coastalFacilities.push({
          id: `pier-${zone}-${idx}`,
          zone,
          kind: 'tourist_pier',
          x: shoreX + 16,
          y: 1.35,
          z,
          widthM: 44,
          depthM: 6.5,
          heightM: 0.7,
          yawRad: 0,
          colorHex: '#8C6239',
        });
      }

      for (const uOffZ of [-22, 0, 22]) {
        const uz = z + uOffZ;
        const uShore = findMainlandBeachX(uz, scenario, 1.8);
        if (uShore === null) continue;
        const ux = uShore - 6 - ((idx + Math.abs(uOffZ)) % 7);
        coastalFacilities.push({
          id: `umbrella-${zone}-${idx}-${uOffZ}`,
          zone,
          kind: 'umbrella_set',
          x: ux,
          y: sampleDryGround(ux, uz, scenario),
          z: uz,
          widthM: 4.2,
          depthM: 4.2,
          heightM: 2.9,
          yawRad: (idx * 0.7 + uOffZ) % (Math.PI * 2),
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
    const sampleAngles = [-Math.PI * 0.88, -Math.PI * 0.68, Math.PI * 0.72, Math.PI * 0.52];
    sampleAngles.forEach((ang, aIdx) => {
      for (let r = 0.72; r <= 1.15; r += 0.04) {
        const px = isl.x + Math.cos(ang) * isl.rx * r;
        const pz = isl.z + Math.sin(ang) * isl.rz * r;
        const m = sampleMacroTerrainMeshY(px, pz, scenario);
        const w = sampleHydrologyWaterAt(px, pz, scenario);
        if (w.kind === null && m.y >= 1.5 && m.y <= 9.5) {
          coastalFacilities.push({
            id: `island-deck-${isl.id}-${aIdx}`,
            zone,
            kind: aIdx === 0 ? 'beach_cafe' : aIdx === 1 ? 'tourist_pier' : 'island_deck',
            x: px,
            y: m.y,
            z: pz,
            widthM: aIdx === 1 ? 26 : 12,
            depthM: aIdx === 1 ? 5.5 : 10,
            heightM: aIdx === 0 ? 4.8 : 0.8,
            yawRad: ang,
            colorHex: aIdx === 0 ? '#F4EFE6' : '#9C734B',
          });
          coastalFacilities.push({
            id: `island-umbrella-${isl.id}-${aIdx}`,
            zone,
            kind: 'umbrella_set',
            x: px - Math.cos(ang) * 7,
            y: sampleDryGround(px - Math.cos(ang) * 7, pz - Math.sin(ang) * 7, scenario),
            z: pz - Math.sin(ang) * 7,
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

  const streetLamps: StreetLampSpec[] = [];
  for (const road of roads) {
    const isCoast = road.kind === 'coastal_boulevard';
    const interval = isCoast ? 65 : 52;
    let nextDist = 20;
    for (let i = 1; i < road.points.length; i++) {
      if (road.cumulativeLengths[i] >= nextDist) {
        const p = road.points[i];
        const prev = road.points[i - 1];
        const ang = Math.atan2(p.z - prev.z, p.x - prev.x);
        const side = Math.floor(nextDist / interval) % 2 === 0 ? 1 : -1;
        const off = road.widthM * 0.5 + 1.4;
        const lx = p.x - Math.sin(ang) * off * side;
        const lz = p.z + Math.cos(ang) * off * side;
        streetLamps.push({
          x: lx,
          y: road.isBridge ? p.y : sampleDryGround(lx, lz, scenario),
          z: lz,
          yawRad: ang + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
          kind: isCoast ? 'coast' : 'town',
        });
        nextDist += interval;
      }
    }
  }

  const northCoastAnchor = northBeachAnchors[Math.floor(northBeachAnchors.length * 0.5)] ?? { x: 640, z: -980 };
  const southCoastAnchor = southBeachAnchors[Math.floor(southBeachAnchors.length * 0.5)] ?? { x: 740, z: 980 };

  const plan: WorldInfrastructurePlan = {
    scenarioId: scenario.id,
    roads,
    trafficLoops,
    buildings,
    parks,
    coastalFacilities,
    streetLamps,
    townBounds: {
      north: {
        minX: colXs[0] - 25,
        maxX: colXs[3] + 25,
        minZ: northRowZs[2] - 25,
        maxZ: northRowZs[0] + 25,
      },
      south: {
        minX: colXs[0] - 25,
        maxX: colXs[3] + 25,
        minZ: southRowZs[0] - 25,
        maxZ: southRowZs[2] + 25,
      },
    },
    coastAnchors: {
      northBeach: { x: northCoastAnchor.x + 25, z: northCoastAnchor.z },
      southBeach: { x: southCoastAnchor.x + 25, z: southCoastAnchor.z },
      foothillNorthCenter: { x: -10, z: northRowZs[1] },
      foothillSouthCenter: { x: -10, z: southRowZs[1] },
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

  const nb = plan.townBounds.north;
  if (x >= nb.minX && x <= nb.maxX && z >= nb.minZ && z <= nb.maxZ) {
    return true;
  }
  const sb = plan.townBounds.south;
  if (x >= sb.minX && x <= sb.maxX && z >= sb.minZ && z <= sb.maxZ) {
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

  return false;
}
