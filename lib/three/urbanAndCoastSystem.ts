import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BuildingLotSpec,
  BuildingMaterialGroup,
  BusStopSpec,
  CoastalFacilitySpec,
  CommTowerSpec,
  CourtyardPathSpec,
  CrosswalkSpec,
  EvacuationShelterSpec,
  generateWorldInfrastructure,
  IntersectionNodeSpec,
  LighthouseSpec,
  ParkPlazaSpec,
  RoadPolylineSpec,
  RoadSignKind,
  RoadSignSpec,
  StreetFurnitureSpec,
  UrbanTreeSpecies,
  UrbanTreeSpec,
  WetlandWalkwaySpec,
  WorldInfrastructurePlan,
} from '@/lib/sim/worldInfrastructure';
import { ScenarioDefinition } from '@/lib/sim/types';
import { TownBlockTerrace } from '@/lib/sim/hydrology';
import { RoadblockSpec, TrafficSignalState, VehicleKind, WorldLifeState } from '@/lib/sim/worldLife';
import type { PbrMaterialSuite } from './pbrMaterials';

export interface RoadSelectionHighlight {
  x: number;
  y: number;
  z: number;
  isClosed: boolean;
}

export interface UrbanAndCoastSystem {
  group: THREE.Group;
  plan: WorldInfrastructurePlan;
  pickableRoadMeshes: THREE.Mesh[];
  update: (
    worldLife: WorldLifeState,
    elapsed: number,
    nightLightFactor?: number,
    wetness?: number,
    lightningFlash?: number,
    roadblocks?: RoadblockSpec[],
    selectedRoad?: RoadSelectionHighlight | null
  ) => void;
  dispose: () => void;
}

// Module-scope scratch objects — zero per-frame allocations inside update()
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _partOffset = new THREE.Vector3();
const _partQuat = new THREE.Quaternion();
const _partEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _color = new THREE.Color();

const MAX_PEDESTRIANS = 240;
const MAX_VEHICLES = 72;
const MAX_ROADBLOCKS = 24;

function makeCanvasTexture(
  width: number,
  height: number,
  maxAnisotropy: number,
  repeatX: number,
  repeatY: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  isColor = true
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createProceduralTextures(maxAnisotropy: number) {
  const asphaltTex = makeCanvasTexture(256, 256, maxAnisotropy, 1, 1, (ctx, w, h) => {
    ctx.fillStyle = '#0d1015';
    ctx.fillRect(0, 0, w, h);
    // Subtle dark wheel-path wear bands
    ctx.fillStyle = 'rgba(24,28,36,0.55)';
    ctx.fillRect(w * 0.18, 0, w * 0.22, h);
    ctx.fillRect(w * 0.60, 0, w * 0.22, h);
    for (let i = 0; i < 4800; i++) {
      const gx = (Math.sin(i * 19.3 + 0.4) * 0.5 + 0.5) * w;
      const gy = (Math.cos(i * 37.1 + 1.2) * 0.5 + 0.5) * h;
      const v = 10 + (i % 15);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      ctx.fillRect(gx, gy, 2, 2);
    }
    // Crisp white edge lines
    ctx.fillStyle = '#e5edf5';
    ctx.fillRect(9, 0, 5, h);
    ctx.fillRect(w - 14, 0, 5, h);
    // Subtle dark curb gutter shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, 8, h);
    ctx.fillRect(w - 8, 0, 8, h);
    // Dashed amber centerline
    ctx.fillStyle = '#f5b82e';
    for (let y = 10; y < h; y += 44) {
      ctx.fillRect(w * 0.5 - 3, y, 6, 24);
    }
  });

  const asphaltBumpTex = makeCanvasTexture(
    128,
    128,
    maxAnisotropy,
    1,
    1,
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2400; i++) {
        const gx = (Math.sin(i * 29.7) * 0.5 + 0.5) * w;
        const gy = (Math.cos(i * 41.3) * 0.5 + 0.5) * h;
        const g = 90 + (i % 80);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(gx, gy, 2, 2);
      }
    },
    false
  );

  const concreteTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#b4b8bd';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      const gx = (Math.sin(i * 23.1) * 0.5 + 0.5) * w;
      const gy = (Math.cos(i * 17.7) * 0.5 + 0.5) * h;
      const g = 160 + (i % 34);
      ctx.fillStyle = `rgb(${g},${g + 1},${g + 2})`;
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.strokeStyle = 'rgba(72,78,86,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();
  });

  const sidewalkTex = makeCanvasTexture(128, 128, maxAnisotropy, 4, 4, (ctx, w, h) => {
    ctx.fillStyle = '#c5beb2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8b8478';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        const shade = ((x + y) / 32) % 2 === 0 ? '#ccc5b8' : '#b7b0a3';
        ctx.fillStyle = shade;
        ctx.fillRect(x + 1, y + 1, 30, 30);
        ctx.strokeRect(x, y, 32, 32);
      }
    }
  });

  const crosswalkTex = makeCanvasTexture(128, 128, maxAnisotropy, 1, 1, (ctx, w, h) => {
    ctx.fillStyle = '#0e1116';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#edf2f7';
    for (let y = 8; y < h; y += 22) {
      ctx.fillRect(6, y, w - 12, 12);
    }
  });

  // 6 distinct Hybrid Modern + Central Asian facade PBR textures
  const glassCurtainTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#5a87a8');
    grad.addColorStop(0.5, '#335d7d');
    grad.addColorStop(1, '#24455e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 6; r++) {
      const y = r * (h / 6);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, y, w, 5);
      for (let c = 0; c < 6; c++) {
        const x = c * (w / 6);
        const glint = (r * 3 + c * 5) % 4 === 0 ? 'rgba(210,238,255,0.32)' : 'rgba(15,34,50,0.22)';
        ctx.fillStyle = glint;
        ctx.fillRect(x + 3, y + 7, w / 6 - 6, h / 6 - 10);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(x, y, 2, h / 6);
      }
    }
  });

  const centralAsianBrickTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#d8bfa2';
    ctx.fillRect(0, 0, w, h);
    // Warm brick courses
    for (let y = 0; y < h; y += 10) {
      ctx.fillStyle = y % 20 === 0 ? 'rgba(155,95,60,0.24)' : 'rgba(125,75,45,0.18)';
      ctx.fillRect(0, y, w, 2);
      const off = (y / 10) % 2 === 0 ? 0 : 12;
      for (let x = off; x < w; x += 24) {
        ctx.fillRect(x, y, 2, 10);
      }
    }
    // Arched windows
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const cx = 32 + c * 64;
        const wy = 24 + r * 84;
        ctx.fillStyle = '#7c4d3b';
        ctx.fillRect(cx - 18, wy + 12, 36, 44);
        ctx.beginPath();
        ctx.arc(cx, wy + 12, 18, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#1b2f40';
        ctx.fillRect(cx - 13, wy + 14, 26, 38);
        ctx.beginPath();
        ctx.arc(cx, wy + 14, 13, Math.PI, 0);
        ctx.fill();
      }
    }
  });

  const modernStuccoTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#ebe6dc';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) {
      const y = r * 64;
      ctx.fillStyle = '#cfc8bc';
      ctx.fillRect(0, y, w, 6);
      for (let c = 0; c < 4; c++) {
        const wx = 12 + c * 62;
        const wy = y + 14;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(wx - 2, wy - 2, 42, 40);
        ctx.fillStyle = '#1e3547';
        ctx.fillRect(wx, wy, 38, 36);
        ctx.fillStyle = 'rgba(203,230,248,0.22)';
        ctx.fillRect(wx + 2, wy + 2, 14, 32);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(wx + 18, wy, 2, 36);
      }
    }
  });

  const ceramicHeritageTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#f0e7d5';
    ctx.fillRect(0, 0, w, h);
    // Turquoise ceramic frieze band
    ctx.fillStyle = '#0e8a9e';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = '#d99b26';
    for (let x = 8; x < w; x += 24) {
      ctx.fillRect(x, 4, 10, 10);
    }
    ctx.fillStyle = '#0e8a9e';
    ctx.fillRect(0, h - 14, w, 14);
    // Ornate geometric arch bays
    for (let c = 0; c < 3; c++) {
      const cx = 44 + c * 84;
      ctx.strokeStyle = '#117a99';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - 26, h - 32);
      ctx.lineTo(cx - 26, 78);
      ctx.arc(cx, 78, 26, Math.PI, 0);
      ctx.lineTo(cx + 26, h - 32);
      ctx.stroke();
      ctx.fillStyle = '#1c3a4c';
      ctx.fillRect(cx - 18, 86, 36, 98);
      ctx.beginPath();
      ctx.arc(cx, 86, 18, Math.PI, 0);
      ctx.fill();
    }
  });

  const industrialMetalTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = x % 16 === 0 ? '#a8b5c4' : '#7b8896';
      ctx.fillRect(x, 0, 4, h);
    }
    // Clerestory glazing band
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 32, w, 34);
    ctx.fillStyle = '#38556e';
    for (let x = 6; x < w; x += 32) {
      ctx.fillRect(x, 36, 22, 26);
    }
    // Cargo bay rolling shutter stripe
    ctx.fillStyle = '#475569';
    ctx.fillRect(48, h - 90, w - 96, 86);
    ctx.fillStyle = '#334155';
    for (let y = h - 82; y < h; y += 10) {
      ctx.fillRect(48, y, w - 96, 3);
    }
  });

  const travertineCivicTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#ebe4d6';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(130,118,98,0.28)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let c = 0; c < 4; c++) {
      const x = 16 + c * 62;
      ctx.fillStyle = '#d4c9b4';
      ctx.fillRect(x - 6, 12, 44, h - 24);
      ctx.fillStyle = '#1d364a';
      ctx.fillRect(x, 28, 32, h - 52);
      ctx.fillStyle = 'rgba(220,238,255,0.2)';
      ctx.fillRect(x + 2, 30, 12, h - 56);
    }
  });

  const woodDeckTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 4, (ctx, w, h) => {
    ctx.fillStyle = '#966c44';
    ctx.fillRect(0, 0, w, h);
    const plankW = 32;
    for (let x = 0; x < w; x += plankW) {
      const tone = (x / plankW) % 3;
      ctx.fillStyle = tone === 0 ? '#a1754b' : tone === 1 ? '#8c633d' : '#976d44';
      ctx.fillRect(x + 1, 0, plankW - 2, h);
      ctx.fillStyle = '#5c3f24';
      ctx.fillRect(x, 0, 2, h);
    }
  });

  const bambooCanopyTex = makeCanvasTexture(128, 128, maxAnisotropy, 3, 2, (ctx, w, h) => {
    ctx.fillStyle = '#d4b483';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      ctx.fillStyle = x % 32 === 0 ? '#c7a470' : '#dec194';
      ctx.fillRect(x, 0, 14, h);
    }
  });

  // 6 matching emissive window masks (warm amber homes + cool modern offices)
  const makeEmissiveMask = (
    drawWindows: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  ) =>
    makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      drawWindows(ctx, w, h);
    });

  const litPalette = (idx: number, coolBias: boolean) => {
    const pick = (idx * 7 + 3) % 11;
    if (pick < 4) return null; // ~36% dark rooms for authentic skyline realism
    if (coolBias && pick % 2 === 0) return '#a8dbff';
    return pick === 10 ? '#fff0bd' : pick >= 7 ? '#ffcb6b' : '#ffb852';
  };

  const glassEmissiveTex = makeEmissiveMask((ctx, w, h) => {
    for (let r = 0; r < 6; r++) {
      const y = r * (h / 6);
      for (let c = 0; c < 6; c++) {
        const col = litPalette(r * 6 + c + 1, true);
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(c * (w / 6) + 4, y + 8, w / 6 - 8, h / 6 - 12);
      }
    }
  });

  const brickEmissiveTex = makeEmissiveMask((ctx, w, h) => {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const col = litPalette(r * 4 + c + 2, false);
        if (!col) continue;
        const cx = 32 + c * 64;
        const wy = 24 + r * 84;
        ctx.fillStyle = col;
        ctx.fillRect(cx - 12, wy + 15, 24, 34);
        ctx.beginPath();
        ctx.arc(cx, wy + 15, 12, Math.PI, 0);
        ctx.fill();
      }
    }
  });

  const stuccoEmissiveTex = makeEmissiveMask((ctx, w, h) => {
    for (let r = 0; r < 4; r++) {
      const y = r * 64;
      for (let c = 0; c < 4; c++) {
        const col = litPalette(r * 4 + c + 5, false);
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(14 + c * 62, y + 16, 34, 32);
      }
    }
  });

  const ceramicEmissiveTex = makeEmissiveMask((ctx, w, h) => {
    for (let c = 0; c < 3; c++) {
      const col = c === 1 ? '#ffd680' : '#ffbd59';
      const cx = 44 + c * 84;
      ctx.fillStyle = col;
      ctx.fillRect(cx - 16, 88, 32, 92);
      ctx.beginPath();
      ctx.arc(cx, 88, 16, Math.PI, 0);
      ctx.fill();
    }
  });

  const industrialEmissiveTex = makeEmissiveMask((ctx, w) => {
    for (let x = 6; x < w; x += 32) {
      const col = litPalette(x, true);
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, 38, 22, 22);
    }
  });

  const travertineEmissiveTex = makeEmissiveMask((ctx, _w, h) => {
    for (let c = 0; c < 4; c++) {
      const col = litPalette(c + 9, false) ?? '#ffcf75';
      ctx.fillStyle = col;
      ctx.fillRect(18 + c * 62, 30, 28, h - 60);
    }
  });

  // Soft radial light pool texture for street-lamp ground pools & halos
  const lampPoolTex = makeCanvasTexture(128, 128, maxAnisotropy, 1, 1, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, w * 0.5);
    grad.addColorStop(0, 'rgba(255, 232, 168, 0.95)');
    grad.addColorStop(0.32, 'rgba(255, 206, 120, 0.45)');
    grad.addColorStop(0.68, 'rgba(255, 184, 88, 0.14)');
    grad.addColorStop(1, 'rgba(255, 184, 88, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });

  // Soft tapered forward headlight beam texture projected onto road asphalt
  const headlightBeamTex = makeCanvasTexture(128, 64, maxAnisotropy, 1, 1, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, h * 0.5, w, h * 0.5);
    grad.addColorStop(0, 'rgba(255, 248, 214, 0.92)');
    grad.addColorStop(0.35, 'rgba(255, 239, 188, 0.42)');
    grad.addColorStop(1, 'rgba(255, 232, 168, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.36);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h * 0.64);
    ctx.closePath();
    ctx.fill();
  });

  // Crushed granite & river-pebble gravel texture for elevated wetland footpath
  const gravelTex = makeCanvasTexture(256, 256, maxAnisotropy, 3, 24, (ctx, w, h) => {
    ctx.fillStyle = '#8b857a';
    ctx.fillRect(0, 0, w, h);
    let seed = 7331;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palette = ['#706b61', '#9c9689', '#aba497', '#615d55', '#b9b2a4', '#7e786d'];
    for (let i = 0; i < 2200; i++) {
      const gx = rand() * w;
      const gy = rand() * h;
      const rx = 1.1 + rand() * 3.2;
      const ry = 0.9 + rand() * 2.6;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      ctx.beginPath();
      ctx.ellipse(gx, gy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(42, 40, 35, 0.14)';
    for (let i = 0; i < 600; i++) {
      ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
    }
  });

  return {
    asphaltTex,
    asphaltBumpTex,
    concreteTex,
    sidewalkTex,
    crosswalkTex,
    facadeMap: {
      glass_curtain: glassCurtainTex,
      central_asian_brick: centralAsianBrickTex,
      modern_stucco: modernStuccoTex,
      ceramic_heritage: ceramicHeritageTex,
      industrial_metal: industrialMetalTex,
      travertine_civic: travertineCivicTex,
    } as Record<BuildingMaterialGroup, THREE.CanvasTexture>,
    emissiveMap: {
      glass_curtain: glassEmissiveTex,
      central_asian_brick: brickEmissiveTex,
      modern_stucco: stuccoEmissiveTex,
      ceramic_heritage: ceramicEmissiveTex,
      industrial_metal: industrialEmissiveTex,
      travertine_civic: travertineEmissiveTex,
    } as Record<BuildingMaterialGroup, THREE.CanvasTexture>,
    woodDeckTex,
    bambooCanopyTex,
    lampPoolTex,
    headlightBeamTex,
    gravelTex,
  };
}

export function buildRoadRibbonGeometry(road: RoadPolylineSpec): THREE.BufferGeometry {
  const pts = road.points;
  const halfW = road.widthM * 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Strict layered vertical ordering prevents coplanar Z-fighting at avenue/ring/street/diagonal intersections
  const zOrderLift = road.isBridge
    ? 0.06
    : road.id.includes('-ave-')
      ? 0.048
      : road.id.includes('-ring')
        ? 0.044
        : road.kind === 'town_avenue'
          ? 0.042
          : road.kind === 'coastal_boulevard'
            ? 0.036
            : road.id.includes('-diag-')
              ? 0.033
              : 0.030;
  const thickDrop = road.isBridge ? 0.12 : 0.08;

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const p = pts[i];
    const vCoord = (road.cumulativeLengths[i] ?? 0) / 14;
    const topY = p.y + zOrderLift;
    const botY = topY - thickDrop;

    // 4-vertex solid beveled asphalt wearing course: L bot, L top, R top, R bot
    positions.push(
      p.x + nx * (halfW + 0.08), botY, p.z + nz * (halfW + 0.08),
      p.x + nx * halfW, topY, p.z + nz * halfW,
      p.x - nx * halfW, topY, p.z - nz * halfW,
      p.x - nx * (halfW + 0.08), botY, p.z - nz * (halfW + 0.08)
    );
    uvs.push(0, vCoord, 0, vCoord, 1, vCoord, 1, vCoord);

    if (i < pts.length - 1) {
      const b = i * 4;
      const n = (i + 1) * 4;
      // CCW winding producing +Y upward surface normal & outward ±X bevels
      indices.push(b, n, b + 1, b + 1, n, n + 1);
      indices.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
      indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildCurbSkirtGeometry(road: RoadPolylineSpec): THREE.BufferGeometry {
  const pts = road.points;
  const roadHalfW = road.widthM * 0.5;
  const extraSidewalk = road.hasSidewalks ? 3.6 : 0.7;
  const outerW = roadHalfW + extraSidewalk;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const p = pts[i];
    // Raised concrete sidewalk (+0.11m) on town roads; sub-base recessed 16cm below asphalt so it never pokes through
    const walkTopY = road.hasSidewalks ? p.y + 0.11 : p.y - 0.08;
    const subBaseY = p.y - 0.16;
    const botY = p.y - 4.5;
    const v = (road.cumulativeLengths[i] ?? 0) / 10;

    // 8-vertex profile per cross-section (true vertical curb face + recessed under-asphalt sub-base):
    positions.push(
      p.x + nx * (outerW + 0.4), botY, p.z + nz * (outerW + 0.4),
      p.x + nx * outerW, walkTopY, p.z + nz * outerW,
      p.x + nx * roadHalfW, walkTopY, p.z + nz * roadHalfW,
      p.x + nx * roadHalfW, subBaseY, p.z + nz * roadHalfW,
      p.x - nx * roadHalfW, subBaseY, p.z - nz * roadHalfW,
      p.x - nx * roadHalfW, walkTopY, p.z - nz * roadHalfW,
      p.x - nx * outerW, walkTopY, p.z - nz * outerW,
      p.x - nx * (outerW + 0.4), botY, p.z - nz * (outerW + 0.4)
    );
    uvs.push(0, v, 0.12, v, 0.28, v, 0.30, v, 0.70, v, 0.72, v, 0.88, v, 1, v);

    if (i < pts.length - 1) {
      const b = i * 8;
      const n = (i + 1) * 8;
      // CCW winding producing +Y upward sidewalk tops and outward curb normals
      indices.push(b, n, b + 1, b + 1, n, n + 1);
      indices.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
      indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3);
      indices.push(b + 3, n + 3, b + 4, b + 4, n + 3, n + 4);
      indices.push(b + 4, n + 4, b + 5, b + 5, n + 4, n + 5);
      indices.push(b + 5, n + 5, b + 6, b + 6, n + 5, n + 6);
      indices.push(b + 6, n + 6, b + 7, b + 7, n + 6, n + 7);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildWetlandGravelRibbonGeometry(walkway: WetlandWalkwaySpec): THREE.BufferGeometry {
  const pts = walkway.points;
  const halfW = walkway.widthM * 0.5 - 0.12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let cumLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    if (i > 0) {
      cumLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const p = pts[i];
    const vCoord = cumLen / 8;
    const topY = p.y + 0.08;
    const botY = p.y - 0.08;

    positions.push(
      p.x + nx * (halfW + 0.08), botY, p.z + nz * (halfW + 0.08),
      p.x + nx * halfW, topY, p.z + nz * halfW,
      p.x - nx * halfW, topY, p.z - nz * halfW,
      p.x - nx * (halfW + 0.08), botY, p.z - nz * (halfW + 0.08)
    );
    uvs.push(0, vCoord, 0, vCoord, 1, vCoord, 1, vCoord);

    if (i < pts.length - 1) {
      const b = i * 4;
      const n = (i + 1) * 4;
      indices.push(b, n, b + 1, b + 1, n, n + 1);
      indices.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
      indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWetlandStoneBaseGeometry(walkway: WetlandWalkwaySpec): THREE.BufferGeometry {
  const pts = walkway.points;
  const innerHalfW = walkway.widthM * 0.5 - 0.14;
  const kerbOuterHalfW = walkway.widthM * 0.5 + 0.36;
  const batterOuterHalfW = walkway.widthM * 0.5 + 1.05;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let cumLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    if (i > 0) {
      cumLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const p = pts[i];
    const v = cumLen / 6;
    const kerbTopY = p.y + 0.14;
    const subBedY = p.y - 0.04;
    const baseY = p.y - 1.65;

    positions.push(
      p.x + nx * batterOuterHalfW, baseY, p.z + nz * batterOuterHalfW,
      p.x + nx * kerbOuterHalfW, kerbTopY, p.z + nz * kerbOuterHalfW,
      p.x + nx * innerHalfW, kerbTopY, p.z + nz * innerHalfW,
      p.x + nx * innerHalfW, subBedY, p.z + nz * innerHalfW,
      p.x - nx * innerHalfW, subBedY, p.z - nz * innerHalfW,
      p.x - nx * innerHalfW, kerbTopY, p.z - nz * innerHalfW,
      p.x - nx * kerbOuterHalfW, kerbTopY, p.z - nz * kerbOuterHalfW,
      p.x - nx * batterOuterHalfW, baseY, p.z - nz * batterOuterHalfW
    );
    uvs.push(0, v, 0.16, v, 0.28, v, 0.30, v, 0.70, v, 0.72, v, 0.84, v, 1, v);

    if (i < pts.length - 1) {
      const b = i * 8;
      const n = (i + 1) * 8;
      for (let k = 0; k < 7; k++) {
        indices.push(b + k, n + k, b + k + 1, b + k + 1, n + k, n + k + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWetlandStoneGravelWalkway(
  walkway: WetlandWalkwaySpec,
  gravelTex: THREE.Texture,
  stoneTex: THREE.Texture,
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'NorthernWetlandStoneGravelWalkway';
  if (walkway.points.length < 2) return grp;

  const baseGeo = buildWetlandStoneBaseGeometry(walkway);
  const baseMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    color: 0x9b958a,
    roughness: 0.92,
    metalness: 0.03,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('stone', baseMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.85,
    });
  }
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  grp.add(baseMesh);

  const gravelGeo = buildWetlandGravelRibbonGeometry(walkway);
  const gravelMat = new THREE.MeshStandardMaterial({
    map: gravelTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const gravelMesh = new THREE.Mesh(gravelGeo, gravelMat);
  gravelMesh.receiveShadow = true;
  grp.add(gravelMesh);

  // Granite trail bollards & rustic timber/steel guide posts flanking both walkway stone kerbs
  const postSpots: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const halfKerb = walkway.widthM * 0.5 + 0.16;
  for (let i = 1; i < walkway.points.length - 1; i += 2) {
    const prev = walkway.points[i - 1];
    const next = walkway.points[i + 1];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const p = walkway.points[i];
    const yaw = Math.atan2(dz, dx);
    postSpots.push({ x: p.x + nx * halfKerb, y: p.y + 0.14, z: p.z + nz * halfKerb, yaw });
    postSpots.push({ x: p.x - nx * halfKerb, y: p.y + 0.14, z: p.z - nz * halfKerb, yaw });
  }

  if (postSpots.length > 0) {
    const stonePostGeo = new THREE.DodecahedronGeometry(0.24, 0);
    stonePostGeo.scale(1.0, 1.55, 1.0);
    const stonePostMat = new THREE.MeshStandardMaterial({
      color: 0xa29c91,
      roughness: 0.88,
      metalness: 0.04,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('stone', stonePostMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.9,
      });
    }
    const postInst = new THREE.InstancedMesh(stonePostGeo, stonePostMat, postSpots.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;

    postSpots.forEach((sp, idx) => {
      _euler.set(0, sp.yaw + idx * 0.4, 0);
      _quat.setFromEuler(_euler);
      _pos.set(sp.x, sp.y + 0.22, sp.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      postInst.setMatrixAt(idx, _mat4);
    });
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    grp.add(postInst);
  }

  // Two raised dry-stone viewing overlooks with gravel pads and stone benches overlooking the SAR river
  if (walkway.overlooks.length > 0) {
    const padBaseGeo = new THREE.CylinderGeometry(1.0, 1.24, 1.8, 10);
    const padTopGeo = new THREE.CylinderGeometry(0.86, 0.88, 0.18, 10);
    const benchGeo = new THREE.BoxGeometry(1.8, 0.46, 0.55);
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x9b7653, roughness: 0.84, metalness: 0.04 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('wood', benchMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.75,
      });
    }

    const baseInst = new THREE.InstancedMesh(padBaseGeo, baseMat, walkway.overlooks.length);
    const topInst = new THREE.InstancedMesh(padTopGeo, gravelMat, walkway.overlooks.length);
    const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, walkway.overlooks.length);
    baseInst.castShadow = true;
    baseInst.receiveShadow = true;
    topInst.receiveShadow = true;
    benchInst.castShadow = true;

    walkway.overlooks.forEach((ov, i) => {
      _euler.set(0, ov.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(ov.x, ov.y - 0.78, ov.z);
      _scale.set(ov.radiusM, 1, ov.radiusM);
      _mat4.compose(_pos, _quat, _scale);
      baseInst.setMatrixAt(i, _mat4);

      _pos.set(ov.x, ov.y + 0.06, ov.z);
      _scale.set(ov.radiusM, 1, ov.radiusM);
      _mat4.compose(_pos, _quat, _scale);
      topInst.setMatrixAt(i, _mat4);

      _pos.set(ov.x, ov.y + 0.36, ov.z + ov.radiusM * 0.45);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      benchInst.setMatrixAt(i, _mat4);
    });
    baseInst.instanceMatrix.needsUpdate = true;
    topInst.instanceMatrix.needsUpdate = true;
    benchInst.instanceMatrix.needsUpdate = true;
    baseInst.computeBoundingSphere();
    topInst.computeBoundingSphere();
    benchInst.computeBoundingSphere();
    grp.add(baseInst, topInst, benchInst);
  }

  return grp;
}

function buildBlockTerracePads(
  terraces: TownBlockTerrace[],
  concreteTex: THREE.Texture,
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'SteppedTownBlockTerracePads';
  if (terraces.length === 0) return grp;

  const padH = 5.0;
  const padMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color: 0xc8c4ba,
    roughness: 0.9,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('concrete', padMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.55,
    });
  }

  const rectTerraces: TownBlockTerrace[] = [];
  const polyTerraces: TownBlockTerrace[] = [];
  for (const t of terraces) {
    if (t.polygonVertices && t.polygonVertices.length >= 3 && t.polygonVertices.length !== 4) {
      polyTerraces.push(t);
    } else if (
      t.polygonVertices &&
      t.polygonVertices.length === 4 &&
      (Math.abs(t.polygonVertices[0].x - t.polygonVertices[3].x) > 0.5 ||
        Math.abs(t.polygonVertices[1].x - t.polygonVertices[2].x) > 0.5)
    ) {
      polyTerraces.push(t);
    } else {
      rectTerraces.push(t);
    }
  }

  if (rectTerraces.length > 0) {
    const padGeo = new THREE.BoxGeometry(1, padH, 1);
    const inst = new THREE.InstancedMesh(padGeo, padMat, rectTerraces.length);
    inst.receiveShadow = true;

    rectTerraces.forEach((t, i) => {
      const w = Math.max(12, t.maxX - t.minX - 13.5);
      const d = Math.max(12, t.maxZ - t.minZ - 13.5);
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      // Top flush at t.gradeY - 0.015 so sidewalks, courtyard paths & lawns sit cleanly on top without soil intrusion
      _pos.set(t.centerX, t.gradeY - 0.015 - padH * 0.5, t.centerZ);
      _scale.set(w, 1, d);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  if (polyTerraces.length > 0) {
    const polyGeos: THREE.BufferGeometry[] = [];
    for (const t of polyTerraces) {
      const rawVerts = t.polygonVertices!;
      // Ensure CCW winding in shape XY=(x, -z) so rotated top cap points +Y
      let area2 = 0;
      for (let i = 0; i < rawVerts.length; i++) {
        const a = rawVerts[i];
        const b = rawVerts[(i + 1) % rawVerts.length];
        area2 += a.x * (-b.z) - b.x * (-a.z);
      }
      const verts = area2 >= 0 ? rawVerts : [...rawVerts].reverse();
      const shape = new THREE.Shape();
      shape.moveTo(verts[0].x, -verts[0].z);
      for (let i = 1; i < verts.length; i++) {
        shape.lineTo(verts[i].x, -verts[i].z);
      }
      shape.closePath();

      const raw = new THREE.ExtrudeGeometry(shape, {
        depth: padH,
        bevelEnabled: false,
      });
      raw.rotateX(-Math.PI * 0.5);
      raw.translate(0, t.gradeY - 0.015 - padH, 0);
      const nonIdx = raw.index ? raw.toNonIndexed() : raw;
      if (nonIdx !== raw) raw.dispose();
      polyGeos.push(nonIdx);
    }
    const merged = mergeGeometries(polyGeos, false);
    polyGeos.forEach((g) => g.dispose());
    if (merged) {
      const polyMesh = new THREE.Mesh(merged, padMat);
      polyMesh.receiveShadow = true;
      grp.add(polyMesh);
    }
  }

  return grp;
}

function buildRoundaboutPlazas(
  intersections: IntersectionNodeSpec[],
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const roundabouts = intersections.filter((ix) => ix.isRoundabout);
  const grp = new THREE.Group();
  grp.name = 'UrbanRoundaboutPlazas';
  if (roundabouts.length === 0) return grp;

  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.88, metalness: 0.04 });
  const graniteMat = new THREE.MeshStandardMaterial({ color: 0xcbd2da, roughness: 0.84, metalness: 0.05 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('stone', graniteMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.85,
    });
  }
  const turfMat = new THREE.MeshStandardMaterial({ color: 0x3b7236, roughness: 0.92, metalness: 0.02 });
  const spireMat = new THREE.MeshStandardMaterial({ color: 0x0e8a9e, roughness: 0.32, metalness: 0.35 });

  const rCount = roundabouts.length;
  const apronInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1.03, 0.14, 28), asphaltMat, rCount);
  const curbInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(5.6, 5.9, 0.34, 24), graniteMat, rCount);
  const turfInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(5.1, 5.1, 0.42, 24), turfMat, rCount);
  const plinthInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 1.9, 1.6, 10), graniteMat, rCount);
  const spireInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.95, 4.2, 8), spireMat, rCount);
  apronInst.receiveShadow = true;
  curbInst.receiveShadow = true;
  turfInst.receiveShadow = true;
  plinthInst.castShadow = true;
  spireInst.castShadow = true;

  roundabouts.forEach((rb, idx) => {
    const rad = rb.roundaboutRadiusM ?? 11.5;
    _euler.set(0, 0, 0);
    _quat.setFromEuler(_euler);

    _pos.set(rb.x, rb.y - 0.01, rb.z);
    _scale.set(rad, 1, rad);
    _mat4.compose(_pos, _quat, _scale);
    apronInst.setMatrixAt(idx, _mat4);

    _scale.set(1, 1, 1);
    _pos.set(rb.x, rb.y + 0.17, rb.z);
    _mat4.compose(_pos, _quat, _scale);
    curbInst.setMatrixAt(idx, _mat4);

    _pos.set(rb.x, rb.y + 0.21, rb.z);
    _mat4.compose(_pos, _quat, _scale);
    turfInst.setMatrixAt(idx, _mat4);

    _pos.set(rb.x, rb.y + 1.0, rb.z);
    _mat4.compose(_pos, _quat, _scale);
    plinthInst.setMatrixAt(idx, _mat4);

    _pos.set(rb.x, rb.y + 3.9, rb.z);
    _mat4.compose(_pos, _quat, _scale);
    spireInst.setMatrixAt(idx, _mat4);
  });

  [apronInst, curbInst, turfInst, plinthInst, spireInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });
  return grp;
}

function buildCrosswalkMeshes(
  crosswalks: CrosswalkSpec[],
  crosswalkTex: THREE.Texture
): { group: THREE.Group; material: THREE.MeshStandardMaterial | null } {
  const grp = new THREE.Group();
  grp.name = 'ZebraCrosswalks';
  if (crosswalks.length === 0) return { group: grp, material: null };

  // Thin volumetric strip so crosswalk edges never disappear into subtle intersection slope transitions
  const geo = new THREE.BoxGeometry(1, 0.08, 1);
  const mat = new THREE.MeshStandardMaterial({
    map: crosswalkTex,
    roughness: 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const inst = new THREE.InstancedMesh(geo, mat, crosswalks.length);
  inst.receiveShadow = true;

  crosswalks.forEach((cw, i) => {
    const mx = (cw.ax + cw.bx) * 0.5;
    const mz = (cw.az + cw.bz) * 0.5;
    const len = Math.max(2.5, Math.hypot(cw.bx - cw.ax, cw.bz - cw.az));
    const yaw = Math.atan2(cw.bx - cw.ax, cw.bz - cw.az);
    _euler.set(0, yaw, 0);
    _quat.setFromEuler(_euler);
    // cw.y is already finished grade + 0.04; top sits cleanly at cw.y + 0.03
    _pos.set(mx, cw.y - 0.01, mz);
    _scale.set(cw.widthM, 1, len * 0.92);
    _mat4.compose(_pos, _quat, _scale);
    inst.setMatrixAt(i, _mat4);
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  grp.add(inst);
  return { group: grp, material: mat };
}

function buildTrafficSignalSystem(intersections: IntersectionNodeSpec[]) {
  const signalized = intersections.filter((i) => i.hasTrafficSignal);
  const grp = new THREE.Group();
  grp.name = 'TrafficSignalMasts';

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.8 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.35 });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pedBoxMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.4 });

  const poleCount = Math.max(1, signalized.length * 2);
  const sigCount = Math.max(1, signalized.length);
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.19, 6.8, 7);
  const armGeo = new THREE.BoxGeometry(3.8, 0.18, 0.18);
  const housingGeo = new THREE.BoxGeometry(0.62, 1.78, 0.56);
  const pedBoxGeo = new THREE.BoxGeometry(0.42, 0.62, 0.36);
  const lensGeo = new THREE.SphereGeometry(0.18, 8, 6);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleCount);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, poleCount);
  const housingInst = new THREE.InstancedMesh(housingGeo, housingMat, poleCount);
  const pedBoxInst = new THREE.InstancedMesh(pedBoxGeo, pedBoxMat, poleCount);

  const nsRedInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);
  const nsYellowInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);
  const nsGreenInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);
  const ewRedInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);
  const ewYellowInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);
  const ewGreenInst = new THREE.InstancedMesh(lensGeo, lensMat, sigCount);

  const indexById = new Map<string, number>();

  signalized.forEach((inter, idx) => {
    indexById.set(inter.id, idx);
    const ox = inter.roadWidthXM * 0.5 + 1.25;
    const oz = inter.roadWidthZM * 0.5 + 1.25;

    // Pole 0: NS signal on NW corner
    _euler.set(0, 0, 0);
    _quat.setFromEuler(_euler);
    _scale.set(1, 1, 1);
    _pos.set(inter.x - ox, inter.y + 3.4, inter.z - oz);
    _mat4.compose(_pos, _quat, _scale);
    poleInst.setMatrixAt(idx * 2, _mat4);

    _pos.set(inter.x - ox + 0.25, inter.y + 2.85, inter.z - oz);
    _mat4.compose(_pos, _quat, _scale);
    pedBoxInst.setMatrixAt(idx * 2, _mat4);

    _pos.set(inter.x - ox + 1.8, inter.y + 6.45, inter.z - oz);
    _mat4.compose(_pos, _quat, _scale);
    armInst.setMatrixAt(idx * 2, _mat4);

    const nsHx = inter.x - ox + 3.1;
    const nsHy = inter.y + 6.15;
    const nsHz = inter.z - oz;
    _pos.set(nsHx, nsHy, nsHz);
    _mat4.compose(_pos, _quat, _scale);
    housingInst.setMatrixAt(idx * 2, _mat4);

    _scale.set(1.05, 1.05, 1.65);
    _pos.set(nsHx, nsHy + 0.52, nsHz);
    _mat4.compose(_pos, _quat, _scale);
    nsRedInst.setMatrixAt(idx, _mat4);
    nsRedInst.setColorAt(idx, _color.set('#3b0a0a'));

    _pos.set(nsHx, nsHy, nsHz);
    _mat4.compose(_pos, _quat, _scale);
    nsYellowInst.setMatrixAt(idx, _mat4);
    nsYellowInst.setColorAt(idx, _color.set('#422006'));

    _pos.set(nsHx, nsHy - 0.52, nsHz);
    _mat4.compose(_pos, _quat, _scale);
    nsGreenInst.setMatrixAt(idx, _mat4);
    nsGreenInst.setColorAt(idx, _color.set('#22c55e'));

    // Pole 1: EW signal on SE corner
    _euler.set(0, Math.PI * 0.5, 0);
    _quat.setFromEuler(_euler);
    _scale.set(1, 1, 1);
    _pos.set(inter.x + ox, inter.y + 3.4, inter.z + oz);
    _mat4.compose(_pos, _quat, _scale);
    poleInst.setMatrixAt(idx * 2 + 1, _mat4);

    _pos.set(inter.x + ox, inter.y + 2.85, inter.z + oz - 0.25);
    _mat4.compose(_pos, _quat, _scale);
    pedBoxInst.setMatrixAt(idx * 2 + 1, _mat4);

    _pos.set(inter.x + ox, inter.y + 6.45, inter.z + oz - 1.8);
    _mat4.compose(_pos, _quat, _scale);
    armInst.setMatrixAt(idx * 2 + 1, _mat4);

    const ewHx = inter.x + ox;
    const ewHy = inter.y + 6.15;
    const ewHz = inter.z + oz - 3.1;
    _pos.set(ewHx, ewHy, ewHz);
    _mat4.compose(_pos, _quat, _scale);
    housingInst.setMatrixAt(idx * 2 + 1, _mat4);

    _scale.set(1.05, 1.05, 1.65);
    _pos.set(ewHx, ewHy + 0.52, ewHz);
    _mat4.compose(_pos, _quat, _scale);
    ewRedInst.setMatrixAt(idx, _mat4);
    ewRedInst.setColorAt(idx, _color.set('#ef4444'));

    _pos.set(ewHx, ewHy, ewHz);
    _mat4.compose(_pos, _quat, _scale);
    ewYellowInst.setMatrixAt(idx, _mat4);
    ewYellowInst.setColorAt(idx, _color.set('#422006'));

    _pos.set(ewHx, ewHy - 0.52, ewHz);
    _mat4.compose(_pos, _quat, _scale);
    ewGreenInst.setMatrixAt(idx, _mat4);
    ewGreenInst.setColorAt(idx, _color.set('#052e16'));
  });

  [
    poleInst,
    armInst,
    housingInst,
    pedBoxInst,
    nsRedInst,
    nsYellowInst,
    nsGreenInst,
    ewRedInst,
    ewYellowInst,
    ewGreenInst,
  ].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });

  function updateSignals(signals: TrafficSignalState[], elapsed: number) {
    const flashOn = Math.floor(elapsed * 2.5) % 2 === 0;
    for (let i = 0; i < signals.length; i++) {
      const s = signals[i];
      const idx = indexById.get(s.intersectionId);
      if (idx === undefined) continue;

      const ns = s.nsAspect;
      nsRedInst.setColorAt(idx, _color.set(ns === 'red' ? '#ef4444' : '#3b0a0a'));
      nsYellowInst.setColorAt(
        idx,
        _color.set(ns === 'yellow' || (ns === 'flash_yellow' && flashOn) ? '#f59e0b' : '#422006')
      );
      nsGreenInst.setColorAt(idx, _color.set(ns === 'green' ? '#22c55e' : '#052e16'));

      const ew = s.ewAspect;
      ewRedInst.setColorAt(idx, _color.set(ew === 'red' ? '#ef4444' : '#3b0a0a'));
      ewYellowInst.setColorAt(
        idx,
        _color.set(ew === 'yellow' || (ew === 'flash_yellow' && flashOn) ? '#f59e0b' : '#422006')
      );
      ewGreenInst.setColorAt(idx, _color.set(ew === 'green' ? '#22c55e' : '#052e16'));
    }
    [nsRedInst, nsYellowInst, nsGreenInst, ewRedInst, ewYellowInst, ewGreenInst].forEach((inst) => {
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    });
  }

  return { group: grp, updateSignals };
}

function buildRoadSignSystem(
  roadSigns: RoadSignSpec[],
  maxAnisotropy: number
): { group: THREE.Group; textures: THREE.Texture[] } {
  const grp = new THREE.Group();
  grp.name = 'UrbanRoadSigns';
  const signTextures: THREE.Texture[] = [];
  if (roadSigns.length === 0) return { group: grp, textures: signTextures };

  const postGeo = new THREE.CylinderGeometry(0.055, 0.075, 3.2, 6);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.78 });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, roadSigns.length);

  roadSigns.forEach((s, i) => {
    _euler.set(0, s.yawRad, 0);
    _quat.setFromEuler(_euler);
    _scale.set(1, 1, 1);
    _pos.set(s.x, s.y + 1.6, s.z);
    _mat4.compose(_pos, _quat, _scale);
    postInst.setMatrixAt(i, _mat4);
  });
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  grp.add(postInst);

  const signKinds: RoadSignKind[] = ['stop', 'ped_crossing', 'speed_40', 'speed_60', 'bridge_ahead'];
  for (const kind of signKinds) {
    const items = roadSigns.filter((s) => s.kind === kind);
    if (items.length === 0) continue;

    const tex = makeCanvasTexture(128, 128, maxAnisotropy, 1, 1, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      if (kind === 'stop') {
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        const pad = 10;
        const cut = 34;
        ctx.moveTo(pad + cut, pad);
        ctx.lineTo(w - pad - cut, pad);
        ctx.lineTo(w - pad, pad + cut);
        ctx.lineTo(w - pad, h - pad - cut);
        ctx.lineTo(w - pad - cut, h - pad);
        ctx.lineTo(pad + cut, h - pad);
        ctx.lineTo(pad, h - pad - cut);
        ctx.lineTo(pad, pad + cut);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('STOP', w * 0.5, h * 0.52);
      } else if (kind === 'ped_crossing') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(w * 0.5, 10);
        ctx.lineTo(w - 10, h - 14);
        ctx.lineTo(10, h - 14);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(w * 0.5 - 5, 48, 10, 26);
        ctx.beginPath();
        ctx.arc(w * 0.5, 38, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(28, 92, 16, 8);
        ctx.fillRect(56, 92, 16, 8);
        ctx.fillRect(84, 92, 16, 8);
      } else if (kind === 'speed_40' || kind === 'speed_60') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 14;
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 46px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(kind === 'speed_40' ? '40' : '60', w * 0.5, h * 0.53);
      } else {
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(10, 14, w - 20, h - 28);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.strokeRect(14, 18, w - 28, h - 36);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(24, 68, w - 48, 10);
        ctx.beginPath();
        ctx.arc(w * 0.5, 68, 28, Math.PI, 0);
        ctx.lineWidth = 7;
        ctx.stroke();
      }
    });

    const plateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.08);
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.65 });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.12 });
    const mats = [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat];
    const plateInst = new THREE.InstancedMesh(plateGeo, mats, items.length);

    items.forEach((s, idx) => {
      _euler.set(0, s.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(s.x, s.y + 3.05, s.z);
      _mat4.compose(_pos, _quat, _scale);
      plateInst.setMatrixAt(idx, _mat4);
    });
    plateInst.instanceMatrix.needsUpdate = true;
    plateInst.computeBoundingSphere();
    grp.add(plateInst);
    signTextures.push(tex);
  }

  return { group: grp, textures: signTextures };
}

function buildCourtyardWalkways(
  paths: CourtyardPathSpec[],
  sidewalkTex: THREE.Texture
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'CourtyardWalkways';
  if (paths.length === 0) return grp;

  const geo = new THREE.BoxGeometry(1, 0.12, 1);
  const mat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    color: 0xd8d0c2,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const inst = new THREE.InstancedMesh(geo, mat, paths.length);
  inst.receiveShadow = true;

  paths.forEach((p, i) => {
    _euler.set(0, p.yawRad, 0);
    _quat.setFromEuler(_euler);
    _pos.set(p.x, p.y, p.z);
    _scale.set(p.widthM, 1, p.lengthM);
    _mat4.compose(_pos, _quat, _scale);
    inst.setMatrixAt(i, _mat4);
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  grp.add(inst);
  return grp;
}

function buildUrbanTreesSystem(
  trees: UrbanTreeSpec[],
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'UrbanStreetAndCourtyardTrees';
  if (trees.length === 0) return grp;

  const streetTrees = trees.filter((t) => t.id.startsWith('utree-st-') || t.id.startsWith('utree-ns-'));
  if (streetTrees.length > 0) {
    const wellGeo = new THREE.CylinderGeometry(1.02, 1.08, 0.12, 10);
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x736353, roughness: 0.92 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('wet_soil', wellMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.9,
      });
    }
    const wellInst = new THREE.InstancedMesh(wellGeo, wellMat, streetTrees.length);
    streetTrees.forEach((t, i) => {
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(t.x, t.y + 0.02, t.z);
      _mat4.compose(_pos, _quat, _scale);
      wellInst.setMatrixAt(i, _mat4);
    });
    wellInst.instanceMatrix.needsUpdate = true;
    wellInst.computeBoundingSphere();
    grp.add(wellInst);
  }

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.30, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3f2e, roughness: 0.92, metalness: 0.02 });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  trunkInst.castShadow = !isSoftwareGl;
  trunkInst.receiveShadow = true;

  const crownGeo = new THREE.IcosahedronGeometry(1.0, 1);
  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.02 });
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, trees.length * 3);
  crownInst.castShadow = !isSoftwareGl;
  crownInst.receiveShadow = true;

  trees.forEach((t, i) => {
    _euler.set(0, t.yawRad, 0);
    _quat.setFromEuler(_euler);

    const trunkH = t.species === 'poplar' ? t.heightM * 0.42 : t.heightM * 0.46;
    const trunkW = t.species === 'cypress' ? 0.72 : 1.0;
    _pos.set(t.x, t.y, t.z);
    _scale.set(trunkW, trunkH, trunkW);
    _mat4.compose(_pos, _quat, _scale);
    trunkInst.setMatrixAt(i, _mat4);

    if (t.species === 'poplar' || t.species === 'cypress') {
      const tiers = [
        { dy: t.heightM * 0.42, rx: t.crownRadiusM * 0.95, ry: t.heightM * 0.24 },
        { dy: t.heightM * 0.64, rx: t.crownRadiusM * 0.82, ry: t.heightM * 0.24 },
        { dy: t.heightM * 0.84, rx: t.crownRadiusM * 0.56, ry: t.heightM * 0.19 },
      ];
      tiers.forEach((tier, cIdx) => {
        _pos.set(t.x, t.y + tier.dy, t.z);
        _scale.set(tier.rx, tier.ry, tier.rx);
        _mat4.compose(_pos, _quat, _scale);
        crownInst.setMatrixAt(i * 3 + cIdx, _mat4);
        crownInst.setColorAt(i * 3 + cIdx, _color.set(t.tintHex));
      });
    } else {
      const lobes = [
        { ox: 0, oy: t.heightM * 0.70, oz: 0, r: t.crownRadiusM },
        { ox: t.crownRadiusM * 0.45, oy: t.heightM * 0.56, oz: t.crownRadiusM * 0.25, r: t.crownRadiusM * 0.76 },
        { ox: -t.crownRadiusM * 0.42, oy: t.heightM * 0.60, oz: -t.crownRadiusM * 0.30, r: t.crownRadiusM * 0.74 },
      ];
      lobes.forEach((lobe, cIdx) => {
        _partOffset.set(lobe.ox, lobe.oy, lobe.oz).applyQuaternion(_quat);
        _pos.set(t.x + _partOffset.x, t.y + _partOffset.y, t.z + _partOffset.z);
        _scale.set(lobe.r, lobe.r * 0.84, lobe.r);
        _mat4.compose(_pos, _quat, _scale);
        crownInst.setMatrixAt(i * 3 + cIdx, _mat4);
        crownInst.setColorAt(i * 3 + cIdx, _color.set(t.tintHex));
      });
    }
  });

  [trunkInst, crownInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });

  return grp;
}

function buildBusStopsAndFurniture(
  busStops: BusStopSpec[],
  furniture: StreetFurnitureSpec[],
  shelters: EvacuationShelterSpec[],
  pbrSuite?: PbrMaterialSuite
): { group: THREE.Group; shelterRingMat: THREE.MeshBasicMaterial | null } {
  const grp = new THREE.Group();
  grp.name = 'StreetAmenities';

  if (busStops.length > 0) {
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.55,
    });
    const signMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    const roofGeo = new THREE.BoxGeometry(5.6, 0.22, 2.4);
    const backGeo = new THREE.BoxGeometry(5.2, 2.5, 0.12);
    const signGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.14, 12);
    signGeo.rotateX(Math.PI * 0.5);

    const roofInst = new THREE.InstancedMesh(roofGeo, frameMat, busStops.length);
    const backInst = new THREE.InstancedMesh(backGeo, glassMat, busStops.length);
    const signInst = new THREE.InstancedMesh(signGeo, signMat, busStops.length);

    busStops.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      _pos.set(b.x, b.y + 2.85, b.z);
      _mat4.compose(_pos, _quat, _scale);
      roofInst.setMatrixAt(i, _mat4);

      _partOffset.set(0, 1.45, -1.0).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      backInst.setMatrixAt(i, _mat4);

      _partOffset.set(2.9, 2.55, 0.75).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      signInst.setMatrixAt(i, _mat4);
    });
    [roofInst, backInst, signInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  const benches = furniture.filter((f) => f.kind === 'bench');
  if (benches.length > 0) {
    const benchGeo = new THREE.BoxGeometry(2.4, 0.65, 0.85);
    const benchMat = new THREE.MeshStandardMaterial({ color: 0xb68b67, roughness: 0.78 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('wood', benchMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.85,
      });
    }
    const inst = new THREE.InstancedMesh(benchGeo, benchMat, benches.length);
    benches.forEach((f, i) => {
      _euler.set(0, f.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(f.x, f.y + 0.52, f.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  const planters = furniture.filter((f) => f.kind === 'planter');
  if (planters.length > 0) {
    const boxGeo = new THREE.BoxGeometry(1.9, 0.75, 1.9);
    const boxMat = new THREE.MeshStandardMaterial({ color: 0xb3bac2, roughness: 0.86 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('concrete', boxMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.65,
      });
    }
    const shrubGeo = new THREE.IcosahedronGeometry(0.95, 1);
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0x2f6f3e, roughness: 0.82 });
    const boxInst = new THREE.InstancedMesh(boxGeo, boxMat, planters.length);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, planters.length);
    planters.forEach((f, i) => {
      _euler.set(0, f.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(f.x, f.y + 0.55, f.z);
      _mat4.compose(_pos, _quat, _scale);
      boxInst.setMatrixAt(i, _mat4);
      _pos.set(f.x, f.y + 1.35, f.z);
      _mat4.compose(_pos, _quat, _scale);
      shrubInst.setMatrixAt(i, _mat4);
    });
    [boxInst, shrubInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  const bollards = furniture.filter((f) => f.kind === 'bollard');
  if (bollards.length > 0) {
    const bGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.92, 8);
    const bMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.75 });
    const inst = new THREE.InstancedMesh(bGeo, bMat, bollards.length);
    bollards.forEach((f, i) => {
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(f.x, f.y + 0.46, f.z);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  const hydrants = furniture.filter((f) => f.kind === 'hydrant');
  if (hydrants.length > 0) {
    const hGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.86, 8);
    const hMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.35 });
    const inst = new THREE.InstancedMesh(hGeo, hMat, hydrants.length);
    hydrants.forEach((f, i) => {
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(f.x, f.y + 0.43, f.z);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  const bins = furniture.filter((f) => f.kind === 'trash_bin');
  if (bins.length > 0) {
    const tGeo = new THREE.CylinderGeometry(0.24, 0.22, 0.88, 8);
    const tMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.65, metalness: 0.25 });
    const inst = new THREE.InstancedMesh(tGeo, tMat, bins.length);
    bins.forEach((f, i) => {
      _euler.set(0, 0, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _pos.set(f.x, f.y + 0.44, f.z);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  let shelterRingMat: THREE.MeshBasicMaterial | null = null;
  if (shelters.length > 0) {
    shelterRingMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x065f46,
      roughness: 0.72,
      metalness: 0.15,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('concrete', padMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.6,
      });
    }
    const padGeo = new THREE.CylinderGeometry(1.0, 1.07, 5.0, 24);
    const ringGeo = new THREE.RingGeometry(0.72, 0.85, 32);
    ringGeo.rotateX(-Math.PI * 0.5);

    const padInst = new THREE.InstancedMesh(padGeo, padMat, shelters.length);
    const ringInst = new THREE.InstancedMesh(ringGeo, shelterRingMat, shelters.length);
    padInst.receiveShadow = true;

    shelters.forEach((sh, i) => {
      const padR = Math.min(18, sh.radiusM * 0.6);
      _quat.identity();
      _pos.set(sh.x, sh.y - 2.5, sh.z);
      _scale.set(padR, 1, padR);
      _mat4.compose(_pos, _quat, _scale);
      padInst.setMatrixAt(i, _mat4);

      _pos.set(sh.x, sh.y + 0.08, sh.z);
      _scale.set(sh.radiusM, 1, sh.radiusM);
      _mat4.compose(_pos, _quat, _scale);
      ringInst.setMatrixAt(i, _mat4);
    });
    padInst.instanceMatrix.needsUpdate = true;
    padInst.computeBoundingSphere();
    ringInst.instanceMatrix.needsUpdate = true;
    ringInst.computeBoundingSphere();
    grp.add(padInst, ringInst);
  }

  return { group: grp, shelterRingMat };
}

function sampleBridgeRoadYAtZ(pts: RoadPolylineSpec['points'], z: number): number {
  if (pts.length === 0) return 0;
  if (z <= pts[0].z) return pts[0].y;
  if (z >= pts[pts.length - 1].z) return pts[pts.length - 1].y;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if ((z >= a.z && z <= b.z) || (z <= a.z && z >= b.z)) {
      const span = b.z - a.z;
      const t = Math.abs(span) < 1e-4 ? 0 : (z - a.z) / span;
      return a.y + (b.y - a.y) * t;
    }
  }
  return pts[Math.floor(pts.length * 0.5)].y;
}

function makeStrutSegmentGeo(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  thickX: number,
  thickY: number
): THREE.BufferGeometry {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.max(0.05, Math.hypot(dx, dy, dz));
  const geo = new THREE.BoxGeometry(thickX, thickY, len);
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5),
    q,
    new THREE.Vector3(1, 1, 1)
  );
  geo.applyMatrix4(m);
  return geo;
}

/**
 * Rebuilds the Valley Bridge as an integrated 4-layer engineering structure:
 * Layer 1 (Bottom): Bedrock-anchored Concrete Piers, Hammerhead Pier Caps & Bank Abutments
 * Layer 2 (Middle - Karkas): Open Steel Warren Truss Frame, Cross-Girders, Sway Bracing & Tied-Arch Ribs
 * Layer 3 (Deck): Closed Reinforced Concrete Bridge Deck Slab, Raised Sidewalks, Parapets & Sloped Guardrails
 * Layer 4 (Top): Textured Dark Asphalt Carriageway (rendered by roadMat at p.y + 0.04)
 */
function buildValleyArchBridgeDetails(
  bridgeRoad: RoadPolylineSpec,
  bridgeSpec: WorldInfrastructurePlan['bridgeSpec'],
  concreteMat: THREE.Material,
  steelMat: THREE.Material,
  railMat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'ValleyArchBridgeStructure';
  const pts = bridgeRoad.points;
  if (pts.length < 4) return grp;

  const bx = bridgeSpec.bridgeX;
  const roadHalfW = bridgeRoad.widthM * 0.5;
  const walkW = bridgeSpec.sidewalkWidthM;
  const parapetW = 0.42;
  const outerW = roadHalfW + walkW + parapetW;
  const slabThick = bridgeSpec.deckSlabThickM;
  const trussDepth = bridgeSpec.trussDepthM;

  // ── LAYER 3A: Closed Reinforced Concrete Bridge Deck Slab + Raised Pedestrian Sidewalks ──
  // Profile strictly seats carriage concrete bed at p.y - 0.06 (below asphalt p.y + 0.04)
  // and bottom soffit at p.y - slabThick (directly atop steel truss top chords).
  const deckPos: number[] = [];
  const deckUv: number[] = [];
  const deckIdx: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const v = (bridgeRoad.cumulativeLengths[i] ?? 0) / 10;
    const bedY = p.y - 0.14;
    const walkY = p.y + 0.16;
    const paraY = p.y + 0.44;
    const botY = p.y - slabThick;
    const innerParaW = roadHalfW + walkW;

    // 10-vertex closed section around deck perimeter:
    // 0: L soffit outer, 1: L parapet outer top, 2: L parapet inner top, 3: L walk inner edge,
    // 4: L road bed, 5: R road bed, 6: R walk inner edge, 7: R parapet inner top,
    // 8: R parapet outer top, 9: R soffit outer
    deckPos.push(
      p.x + outerW, botY, p.z,
      p.x + outerW, paraY, p.z,
      p.x + innerParaW, paraY, p.z,
      p.x + innerParaW, walkY, p.z,
      p.x + roadHalfW, walkY, p.z,
      p.x + roadHalfW, bedY, p.z,
      p.x - roadHalfW, bedY, p.z,
      p.x - roadHalfW, walkY, p.z,
      p.x - innerParaW, walkY, p.z,
      p.x - innerParaW, paraY, p.z,
      p.x - outerW, paraY, p.z,
      p.x - outerW, botY, p.z
    );
    for (let k = 0; k < 12; k++) {
      deckUv.push(k / 11, v);
    }

    if (i < pts.length - 1) {
      const b = i * 12;
      const n = (i + 1) * 12;
      for (let k = 0; k < 11; k++) {
        deckIdx.push(b + k, b + k + 1, n + k, b + k + 1, n + k + 1, n + k);
      }
      // Close bottom soffit underside so steel truss connects into a solid ceiling
      deckIdx.push(b + 11, b, n + 11, b, n, n + 11);
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();
  const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  grp.add(deckMesh);

  // ── LAYER 1: Concrete Bank Abutments, Twin-Column River/Valley Piers & Hammerhead Caps ──
  const concreteParts: THREE.BufferGeometry[] = [];
  const steelParts: THREE.BufferGeometry[] = [];
  const railParts: THREE.BufferGeometry[] = [];

  // North & South sloped concrete embankment abutments anchoring ramps cleanly into town ground
  for (const dir of [-1, 1] as const) {
    const zStart = dir < 0 ? bridgeSpec.bridgeStartZ : bridgeSpec.bridgeEndZ - 32;
    const zEnd = dir < 0 ? bridgeSpec.bridgeStartZ + 32 : bridgeSpec.bridgeEndZ;
    const zMidAbut = (zStart + zEnd) * 0.5;
    const topAbutY = sampleBridgeRoadYAtZ(pts, zMidAbut) - slabThick;
    const abutH = Math.max(10, topAbutY + 14);
    const abutGeo = new THREE.BoxGeometry(outerW * 2 + 1.2, abutH, 32);
    abutGeo.translate(bx, topAbutY - abutH * 0.5, zMidAbut);
    concreteParts.push(abutGeo);

    // Wing walls
    for (const side of [-1, 1] as const) {
      const wing = new THREE.BoxGeometry(0.95, abutH * 0.65, 22);
      wing.translate(bx + side * (outerW + 0.55), topAbutY - abutH * 0.28, zMidAbut);
      concreteParts.push(wing);
    }
  }

  // 6 Concrete Twin-Column Piers + Pier Caps + Steel Elastomeric Bearing Pedestals
  const pierDefs = [
    { z: bridgeSpec.midZ - 235, isTruss: false },
    { z: bridgeSpec.trussStartZ, isTruss: true },
    { z: bridgeSpec.midZ - 90, isTruss: true },
    { z: bridgeSpec.midZ + 90, isTruss: true },
    { z: bridgeSpec.trussEndZ, isTruss: true },
    { z: bridgeSpec.midZ + 235, isTruss: false },
  ];

  const getStructureDepthAt = (z: number): number => {
    if (z >= bridgeSpec.trussStartZ && z <= bridgeSpec.trussEndZ) return trussDepth;
    if (z < bridgeSpec.trussStartZ) {
      const u = Math.max(0, Math.min(1, (bridgeSpec.trussStartZ - z) / Math.max(1, bridgeSpec.trussStartZ - (bridgeSpec.bridgeStartZ + 32))));
      return trussDepth * (1 - u) + 1.45 * u;
    }
    const u = Math.max(0, Math.min(1, (z - bridgeSpec.trussEndZ) / Math.max(1, (bridgeSpec.bridgeEndZ - 32) - bridgeSpec.trussEndZ)));
    return trussDepth * (1 - u) + 1.45 * u;
  };

  for (const pd of pierDefs) {
    const localDeckY = sampleBridgeRoadYAtZ(pts, pd.z);
    const localDepth = getStructureDepthAt(pd.z);
    const bearingTopY = localDeckY - slabThick - localDepth;
    const capH = 1.45;
    const capY = bearingTopY - 0.35;
    const pierBottomY = -28;
    const colH = Math.max(8, capY - capH - pierBottomY);

    // Wide Hammerhead Concrete Pier Cap Beam
    const capGeo = new THREE.BoxGeometry(outerW * 2 - 1.2, capH, 3.6);
    capGeo.translate(bx, capY - capH * 0.5, pd.z);
    concreteParts.push(capGeo);

    // Dual Tapered Concrete Columns + Web Shear Diaphragm + Plinth Footing
    for (const side of [-1, 1] as const) {
      const col = new THREE.BoxGeometry(2.6, colH, 2.7);
      col.translate(bx + side * 4.8, pierBottomY + colH * 0.5, pd.z);
      concreteParts.push(col);
    }
    const web = new THREE.BoxGeometry(7.2, colH * 0.85, 1.4);
    web.translate(bx, pierBottomY + colH * 0.425, pd.z);
    concreteParts.push(web);

    const footing = new THREE.BoxGeometry(15.2, 4.2, 5.0);
    footing.translate(bx, pierBottomY + 2.1, pd.z);
    concreteParts.push(footing);

    // Steel Bearing Pedestals on Pier Cap directly touching truss lower chords
    for (const chordX of [-roadHalfW - 0.4, -roadHalfW * 0.48, roadHalfW * 0.48, roadHalfW + 0.4]) {
      const pad = new THREE.BoxGeometry(0.95, 0.38, 1.2);
      pad.translate(bx + chordX, capY + 0.19, pd.z);
      steelParts.push(pad);
    }
  }

  // ── LAYER 2: Steel Warren Truss Karkas (between Pier Caps and Concrete Deck Slab) ──
  const karkasStartZ = bridgeSpec.bridgeStartZ + 28;
  const karkasEndZ = bridgeSpec.bridgeEndZ - 28;
  const baySizeM = 18;
  const totalBays = Math.max(12, Math.round((karkasEndZ - karkasStartZ) / baySizeM));
  const chordOffsetsX = [-roadHalfW - 0.4, -roadHalfW * 0.48, roadHalfW * 0.48, roadHalfW + 0.4];

  for (let b = 0; b < totalBays; b++) {
    const z0 = karkasStartZ + ((karkasEndZ - karkasStartZ) * b) / totalBays;
    const z1 = karkasStartZ + ((karkasEndZ - karkasStartZ) * (b + 1)) / totalBays;
    const zMid = (z0 + z1) * 0.5;

    const top0 = sampleBridgeRoadYAtZ(pts, z0) - slabThick + 0.04;
    const top1 = sampleBridgeRoadYAtZ(pts, z1) - slabThick + 0.04;
    const topMid = sampleBridgeRoadYAtZ(pts, zMid) - slabThick + 0.04;

    const bot0 = top0 - getStructureDepthAt(z0) + 0.35;
    const bot1 = top1 - getStructureDepthAt(z1) + 0.35;

    for (const cx of chordOffsetsX) {
      const wx = bx + cx;
      // Top & bottom longitudinal steel truss chords
      steelParts.push(makeStrutSegmentGeo(wx, top0, z0, wx, top1, z1, 0.56, 0.58));
      steelParts.push(makeStrutSegmentGeo(wx, bot0, z0, wx, bot1, z1, 0.62, 0.66));

      // Vertical web post at bay start
      const postH = Math.max(0.8, top0 - bot0);
      const post = new THREE.BoxGeometry(0.42, postH, 0.42);
      post.translate(wx, (top0 + bot0) * 0.5, z0);
      steelParts.push(post);

      // Alternating Warren diagonal steel truss struts (\ and /)
      if (b % 2 === 0) {
        steelParts.push(makeStrutSegmentGeo(wx, bot0, z0, wx, top1, z1, 0.4, 0.4));
      } else {
        steelParts.push(makeStrutSegmentGeo(wx, top0, z0, wx, bot1, z1, 0.4, 0.4));
      }
    }

    // Transverse steel floor cross-girders directly supporting deck slab (every half bay = 9m)
    for (const gz of [z0, zMid]) {
      const gTop = gz === z0 ? top0 : topMid;
      const crossGirder = new THREE.BoxGeometry(outerW * 2 - 0.6, 0.55, 0.44);
      crossGirder.translate(bx, gTop - 0.25, gz);
      steelParts.push(crossGirder);
    }

    // Lower lateral wind X-bracing between outer bottom chords
    const xL = bx - roadHalfW - 0.4;
    const xR = bx + roadHalfW + 0.4;
    steelParts.push(makeStrutSegmentGeo(xL, bot0, z0, xR, bot1, z1, 0.26, 0.26));
    steelParts.push(makeStrutSegmentGeo(xR, bot0, z0, xL, bot1, z1, 0.26, 0.26));
  }

  // Overhead Twin Steel Tied-Arch Ribs & Portal Wind Bracing over Central River Span
  const archSpanHalf = 118;
  const archSegs = 22;
  const archXOff = roadHalfW + 0.35;
  for (let i = 0; i < archSegs; i++) {
    const u0 = (i / archSegs) * 2 - 1;
    const u1 = ((i + 1) / archSegs) * 2 - 1;
    const z0 = bridgeSpec.midZ + u0 * archSpanHalf;
    const z1 = bridgeSpec.midZ + u1 * archSpanHalf;
    const deck0 = sampleBridgeRoadYAtZ(pts, z0);
    const deck1 = sampleBridgeRoadYAtZ(pts, z1);
    const ay0 = deck0 + 22 * (1 - u0 * u0);
    const ay1 = deck1 + 22 * (1 - u1 * u1);

    for (const side of [-1, 1] as const) {
      const sx = bx + side * archXOff;
      steelParts.push(makeStrutSegmentGeo(sx, ay0, z0, sx, ay1, z1, 1.05, 1.25));
      if (i > 0 && i % 2 === 0) {
        const dropH = Math.max(1.2, ay0 - (deck0 + 0.16));
        const hanger = new THREE.CylinderGeometry(0.16, 0.16, dropH, 6);
        hanger.translate(sx, deck0 + 0.16 + dropH * 0.5, z0);
        steelParts.push(hanger);
      }
    }

    if (i > 3 && i < archSegs - 3 && i % 2 === 0) {
      const brace = new THREE.BoxGeometry(archXOff * 2 + 1.0, 0.68, 0.68);
      brace.translate(bx, ay0, z0);
      steelParts.push(brace);
    }
  }

  // ── LAYER 3B: Continuous Sloped Steel Guardrails (Inner Traffic Curb + Outer Parapet) ──
  const railLines = [
    { xOff: -(roadHalfW + 0.16), baseLift: 0.16, height: 0.88 },
    { xOff: +(roadHalfW + 0.16), baseLift: 0.16, height: 0.88 },
    { xOff: -(outerW - parapetW * 0.5), baseLift: 0.44, height: 0.92 },
    { xOff: +(outerW - parapetW * 0.5), baseLift: 0.44, height: 0.92 },
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a.z < bridgeSpec.bridgeStartZ - 4 || b.z > bridgeSpec.bridgeEndZ + 4) continue;
    for (const rl of railLines) {
      const rx = bx + rl.xOff;
      // Vertical steel stanchion post
      const post = new THREE.BoxGeometry(0.16, rl.height, 0.16);
      post.translate(rx, a.y + rl.baseLift + rl.height * 0.5, a.z);
      railParts.push(post);
      // Top & mid continuous sloped guardrails
      railParts.push(
        makeStrutSegmentGeo(
          rx,
          a.y + rl.baseLift + rl.height,
          a.z,
          rx,
          b.y + rl.baseLift + rl.height,
          b.z,
          0.14,
          0.14
        )
      );
      railParts.push(
        makeStrutSegmentGeo(
          rx,
          a.y + rl.baseLift + rl.height * 0.55,
          a.z,
          rx,
          b.y + rl.baseLift + rl.height * 0.55,
          b.z,
          0.12,
          0.12
        )
      );
    }
  }

  const mergedConcrete = mergeGeometries(concreteParts, false);
  concreteParts.forEach((g) => g.dispose());
  if (mergedConcrete) {
    const m = new THREE.Mesh(mergedConcrete, concreteMat);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
  }

  const mergedSteel = mergeGeometries(steelParts, false);
  steelParts.forEach((g) => g.dispose());
  if (mergedSteel) {
    const m = new THREE.Mesh(mergedSteel, steelMat);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
  }

  const mergedRails = mergeGeometries(railParts, false);
  railParts.forEach((g) => g.dispose());
  if (mergedRails) {
    const m = new THREE.Mesh(mergedRails, railMat);
    grp.add(m);
  }

  return grp;
}

function populateTownBuildings(
  buildings: BuildingLotSpec[],
  facadeMap: Record<BuildingMaterialGroup, THREE.Texture>,
  emissiveMap: Record<BuildingMaterialGroup, THREE.Texture>,
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
): { group: THREE.Group; facadeMaterials: THREE.MeshStandardMaterial[] } {
  const grp = new THREE.Group();
  grp.name = 'FoothillTownBuildings';
  const facadeMaterials: THREE.MeshStandardMaterial[] = [];
  const count = buildings.length;
  if (count === 0) return { group: grp, facadeMaterials };

  // Shared grounded concrete plinth skirt for all 320+ buildings
  const plinthGeo = new THREE.BoxGeometry(1, 1, 1);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x6b727d,
    roughness: 0.9,
    metalness: 0.04,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('concrete', plinthMat, {
      albedo: false,
      normal: true,
      roughness: true,
      normalScale: 0.7,
    });
  }
  const plinthInst = new THREE.InstancedMesh(plinthGeo, plinthMat, count);
  plinthInst.receiveShadow = true;

  // Shared rooftop cornice/parapet slab
  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  const roofMat = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    metalness: 0.12,
  });
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, count);

  // Ground-floor awning / accent trim band
  const accentGeo = new THREE.BoxGeometry(1, 1, 1);
  const accentMat = new THREE.MeshStandardMaterial({
    roughness: 0.55,
    metalness: 0.15,
  });
  const accentInst = new THREE.InstancedMesh(accentGeo, accentMat, count);

  // Group main bodies by PBR materialGroup (6 distinct facade materials & roughness/metalness)
  const matProps: Record<BuildingMaterialGroup, { roughness: number; metalness: number }> = {
    glass_curtain: { roughness: 0.16, metalness: 0.72 },
    central_asian_brick: { roughness: 0.84, metalness: 0.04 },
    modern_stucco: { roughness: 0.74, metalness: 0.08 },
    ceramic_heritage: { roughness: 0.42, metalness: 0.22 },
    industrial_metal: { roughness: 0.48, metalness: 0.62 },
    travertine_civic: { roughness: 0.68, metalness: 0.08 },
  };

  const groups = Object.keys(matProps) as BuildingMaterialGroup[];
  for (const gKey of groups) {
    const items = buildings.filter((b) => b.materialGroup === gKey);
    if (items.length === 0) continue;

    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bMat = new THREE.MeshStandardMaterial({
      map: facadeMap[gKey],
      emissive: new THREE.Color(gKey === 'glass_curtain' ? 0xdbeeff : 0xffd584),
      emissiveMap: emissiveMap[gKey],
      emissiveIntensity: 0.0,
      roughness: matProps[gKey].roughness,
      metalness: matProps[gKey].metalness,
    });
    facadeMaterials.push(bMat);
    const inst = new THREE.InstancedMesh(bGeo, bMat, items.length);
    inst.castShadow = !isSoftwareGl;
    inst.receiveShadow = true;

    items.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      // b.y is finished ground-floor terrace elevation
      _pos.set(b.x, b.y + b.heightM * 0.5, b.z);
      _scale.set(b.widthM, b.heightM, b.depthM);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(i, _mat4);
      inst.setColorAt(i, _color.set(b.facadeHex));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  }

  // Plinths, roofs, and accent trim
  buildings.forEach((b, i) => {
    _euler.set(0, b.yawRad, 0);
    _quat.setFromEuler(_euler);

    const plinthH = 7.5;
    _pos.set(b.x, b.y - plinthH * 0.5, b.z);
    _scale.set(b.widthM + 1.4, plinthH, b.depthM + 1.4);
    _mat4.compose(_pos, _quat, _scale);
    plinthInst.setMatrixAt(i, _mat4);

    _pos.set(b.x, b.y + b.heightM + 0.4, b.z);
    _scale.set(b.widthM + 0.9, 0.85, b.depthM + 0.9);
    _mat4.compose(_pos, _quat, _scale);
    roofInst.setMatrixAt(i, _mat4);
    roofInst.setColorAt(i, _color.set(b.roofHex));

    _pos.set(b.x, b.y + 3.0, b.z);
    _scale.set(b.widthM + 1.35, 0.52, b.depthM + 1.35);
    _mat4.compose(_pos, _quat, _scale);
    accentInst.setMatrixAt(i, _mat4);
    accentInst.setColorAt(i, _color.set(b.accentHex));
  });

  [plinthInst, roofInst, accentInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });

  // --- Archetype-specific architectural silhouette layers (GPU Instanced) ---

  // 1. Domed Heritage (mosque_domed, madrasa_arch, chorsu_bazaar, cultural_museum)
  const domed = buildings.filter((b) => b.archetype === 'domed_heritage');
  if (domed.length > 0) {
    const domeGeo = new THREE.SphereGeometry(0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const domeMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.32 });
    const domeInst = new THREE.InstancedMesh(domeGeo, domeMat, domed.length);

    const drumGeo = new THREE.CylinderGeometry(0.46, 0.48, 1, 14);
    const drumMat = new THREE.MeshStandardMaterial({ color: 0xefe6d5, roughness: 0.72 });
    const drumInst = new THREE.InstancedMesh(drumGeo, drumMat, domed.length);

    const spireGeo = new THREE.CylinderGeometry(0.18, 0.32, 1, 8);
    const spireInst = new THREE.InstancedMesh(spireGeo, drumMat, domed.length * 2);

    domed.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const minDim = Math.min(b.widthM, b.depthM);
      const domeDiam = minDim * 0.68;
      const topY = b.y + b.heightM + 0.8;

      _pos.set(b.x, topY + 1.4, b.z);
      _scale.set(domeDiam, 2.8, domeDiam);
      _mat4.compose(_pos, _quat, _scale);
      drumInst.setMatrixAt(i, _mat4);

      _pos.set(b.x, topY + 2.5, b.z);
      _scale.set(domeDiam * 1.02, domeDiam * 0.92, domeDiam * 1.02);
      _mat4.compose(_pos, _quat, _scale);
      domeInst.setMatrixAt(i, _mat4);
      domeInst.setColorAt(i, _color.set(b.roofHex));

      for (const side of [-1, 1]) {
        _partOffset.set(side * (b.widthM * 0.44), b.heightM + 4.8, 0).applyQuaternion(_quat);
        _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
        _scale.set(2.2, 9.8, 2.2);
        _mat4.compose(_pos, _quat, _scale);
        spireInst.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), _mat4);
      }
    });
    [domeInst, drumInst, spireInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // 2. Glass Towers (office_glass_tower, residential_tower, business_bank, water_tower)
  const towers = buildings.filter((b) => b.archetype === 'glass_tower');
  if (towers.length > 0) {
    const crownGeo = new THREE.BoxGeometry(1, 1, 1);
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0x0f2a40,
      roughness: 0.14,
      metalness: 0.85,
    });
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, towers.length);

    const mastGeo = new THREE.CylinderGeometry(0.14, 0.28, 1, 6);
    const mastMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.8 });
    const mastInst = new THREE.InstancedMesh(mastGeo, mastMat, towers.length);

    towers.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const topY = b.y + b.heightM;
      _pos.set(b.x, topY + 2.3, b.z);
      _scale.set(b.widthM * 0.68, 3.8, b.depthM * 0.68);
      _mat4.compose(_pos, _quat, _scale);
      crownInst.setMatrixAt(i, _mat4);

      _pos.set(b.x, topY + 7.2, b.z);
      _scale.set(1, 6.2, 1);
      _mat4.compose(_pos, _quat, _scale);
      mastInst.setMatrixAt(i, _mat4);
    });
    [crownInst, mastInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // 3. Pitched Villas & Choyxonas (terraced_villa, choyxona, restaurant_cafe, kindergarten, park_pavilion)
  const villas = buildings.filter((b) => b.archetype === 'pitched_villa');
  if (villas.length > 0) {
    const hipGeo = new THREE.ConeGeometry(0.72, 1, 4);
    hipGeo.rotateY(Math.PI * 0.25);
    const hipMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.08 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('roof_tile', hipMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.95,
      });
    }
    const hipInst = new THREE.InstancedMesh(hipGeo, hipMat, villas.length);

    villas.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(b.x, b.y + b.heightM + 2.4, b.z);
      _scale.set(b.widthM * 1.12, 3.4, b.depthM * 1.12);
      _mat4.compose(_pos, _quat, _scale);
      hipInst.setMatrixAt(i, _mat4);
      hipInst.setColorAt(i, _color.set(b.roofHex));
    });
    hipInst.instanceMatrix.needsUpdate = true;
    if (hipInst.instanceColor) hipInst.instanceColor.needsUpdate = true;
    hipInst.computeBoundingSphere();
    grp.add(hipInst);
  }

  // 4. Bazaar Halls (market_hall, shopping_mall, tech_pavilion, bus_terminal)
  const bazaars = buildings.filter((b) => b.archetype === 'bazaar_hall');
  if (bazaars.length > 0) {
    const vaultGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, false, 0, Math.PI);
    vaultGeo.rotateZ(Math.PI * 0.5);
    const vaultMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 });
    const vaultInst = new THREE.InstancedMesh(vaultGeo, vaultMat, bazaars.length);

    bazaars.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(b.x, b.y + b.heightM + 0.8, b.z);
      _scale.set(b.widthM * 0.94, 4.8, b.depthM * 0.72);
      _mat4.compose(_pos, _quat, _scale);
      vaultInst.setMatrixAt(i, _mat4);
      vaultInst.setColorAt(i, _color.set(b.accentHex));
    });
    vaultInst.instanceMatrix.needsUpdate = true;
    if (vaultInst.instanceColor) vaultInst.instanceColor.needsUpdate = true;
    vaultInst.computeBoundingSphere();
    grp.add(vaultInst);
  }

  // 5. Civic Colonnades (civic_center, school_complex, clinic_hospital, library_hall, amphitheater, evacuation_shelter)
  const civics = buildings.filter((b) => b.archetype === 'civic_colonnade');
  if (civics.length > 0) {
    const colGeo = new THREE.CylinderGeometry(0.36, 0.42, 1, 8);
    const colMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.6 });
    const colInst = new THREE.InstancedMesh(colGeo, colMat, civics.length * 4);

    civics.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      for (let c = 0; c < 4; c++) {
        const cx = ((c / 3) * 2 - 1) * b.widthM * 0.34;
        _partOffset.set(cx, b.heightM * 0.42, b.depthM * 0.54).applyQuaternion(_quat);
        _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
        _scale.set(1, b.heightM * 0.84, 1);
        _mat4.compose(_pos, _quat, _scale);
        colInst.setMatrixAt(i * 4 + c, _mat4);
      }
    });
    colInst.instanceMatrix.needsUpdate = true;
    colInst.computeBoundingSphere();
    grp.add(colInst);
  }

  // 6. Courtyard Houses — recessed inner courtyard shadow cap
  const courtyards = buildings.filter((b) => b.archetype === 'courtyard_house');
  if (courtyards.length > 0) {
    const wellGeo = new THREE.BoxGeometry(1, 0.25, 1);
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x3b583d, roughness: 0.92 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('wet_soil', wellMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.7,
      });
    }
    const wellInst = new THREE.InstancedMesh(wellGeo, wellMat, courtyards.length);
    courtyards.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(b.x, b.y + b.heightM + 0.88, b.z);
      _scale.set(b.widthM * 0.52, 1, b.depthM * 0.52);
      _mat4.compose(_pos, _quat, _scale);
      wellInst.setMatrixAt(i, _mat4);
    });
    wellInst.instanceMatrix.needsUpdate = true;
    wellInst.computeBoundingSphere();
    grp.add(wellInst);
  }

  // 7. Balcony Apartments — projecting balconies & steel guardrails across bays & floors
  const apartments = buildings.filter((b) => b.archetype === 'balcony_apartment');
  if (apartments.length > 0) {
    const balGeo = new THREE.BoxGeometry(1, 0.24, 1);
    const balMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('concrete', balMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.5,
      });
    }
    const railGeo = new THREE.BoxGeometry(1, 0.85, 0.12);
    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.7 });
    const maxSlots = apartments.length * 6;
    const balInst = new THREE.InstancedMesh(balGeo, balMat, maxSlots);
    const railInst = new THREE.InstancedMesh(railGeo, railMat, maxSlots);
    let slotIdx = 0;
    apartments.forEach((b) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const levels = Math.min(3, Math.max(2, b.floors - 1));
      for (let t = 0; t < levels; t++) {
        const ly = b.y + b.heightM * ((t + 1) / (levels + 1));
        for (const bxOff of [-b.widthM * 0.26, b.widthM * 0.26]) {
          if (slotIdx >= maxSlots) break;
          _partOffset.set(bxOff, ly - b.y, b.depthM * 0.5 + 0.75).applyQuaternion(_quat);
          _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
          _scale.set(b.widthM * 0.34, 1, 1.55);
          _mat4.compose(_pos, _quat, _scale);
          balInst.setMatrixAt(slotIdx, _mat4);

          _partOffset.set(bxOff, ly - b.y + 0.5, b.depthM * 0.5 + 1.45).applyQuaternion(_quat);
          _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
          _scale.set(b.widthM * 0.34, 1, 1);
          _mat4.compose(_pos, _quat, _scale);
          railInst.setMatrixAt(slotIdx, _mat4);
          slotIdx++;
        }
      }
    });
    balInst.count = slotIdx;
    railInst.count = slotIdx;
    [balInst, railInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // 8. Industrial Bays — rooftop mechanical vent ducts
  const industrials = buildings.filter((b) => b.archetype === 'industrial_bay');
  if (industrials.length > 0) {
    const ventGeo = new THREE.BoxGeometry(1, 1, 1);
    const ventMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.7 });
    const ventInst = new THREE.InstancedMesh(ventGeo, ventMat, industrials.length);
    industrials.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(b.x, b.y + b.heightM + 1.6, b.z);
      _scale.set(b.widthM * 0.32, 1.8, b.depthM * 0.25);
      _mat4.compose(_pos, _quat, _scale);
      ventInst.setMatrixAt(i, _mat4);
    });
    ventInst.instanceMatrix.needsUpdate = true;
    ventInst.computeBoundingSphere();
    grp.add(ventInst);
  }

  // 9. Entrance Portals + Cantilevered Canopies on Street-Facing Facades
  {
    const canopyGeo = new THREE.BoxGeometry(1, 0.24, 1);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 });
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, count);
    const portalGeo = new THREE.BoxGeometry(1, 1, 0.45);
    const portalMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.12,
      roughness: 0.18,
      metalness: 0.55,
    });
    const portalInst = new THREE.InstancedMesh(portalGeo, portalMat, count);

    buildings.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const pw = Math.min(5.2, b.widthM * 0.32);

      _partOffset.set(0, 1.85, b.depthM * 0.5 + 0.16).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
      _scale.set(pw, 3.6, 1);
      _mat4.compose(_pos, _quat, _scale);
      portalInst.setMatrixAt(i, _mat4);

      _partOffset.set(0, 3.72, b.depthM * 0.5 + 1.05).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
      _scale.set(pw + 1.2, 1, 2.2);
      _mat4.compose(_pos, _quat, _scale);
      canopyInst.setMatrixAt(i, _mat4);
    });
    [portalInst, canopyInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // 10. Architectural Vertical Facade Pilasters / Window Frame Relief on Multi-Story Buildings
  const tallOrMid = buildings.filter((b) => b.floors >= 2);
  if (tallOrMid.length > 0) {
    const pilGeo = new THREE.BoxGeometry(0.45, 1, 0.35);
    const pilMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72, metalness: 0.14 });
    const pilInst = new THREE.InstancedMesh(pilGeo, pilMat, tallOrMid.length * 4);
    tallOrMid.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const offsets = [
        [-b.widthM * 0.34, b.depthM * 0.5 + 0.1],
        [b.widthM * 0.34, b.depthM * 0.5 + 0.1],
        [-b.widthM * 0.34, -b.depthM * 0.5 - 0.1],
        [b.widthM * 0.34, -b.depthM * 0.5 - 0.1],
      ];
      offsets.forEach(([ox, oz], k) => {
        _partOffset.set(ox, b.heightM * 0.5, oz).applyQuaternion(_quat);
        _pos.set(b.x + _partOffset.x, b.y + _partOffset.y, b.z + _partOffset.z);
        _scale.set(1, b.heightM * 0.96, 1);
        _mat4.compose(_pos, _quat, _scale);
        pilInst.setMatrixAt(i * 4 + k, _mat4);
      });
    });
    pilInst.instanceMatrix.needsUpdate = true;
    pilInst.computeBoundingSphere();
    grp.add(pilInst);
  }

  // 11. Rooftop HVAC Chillers & Solar PV Arrays
  const flatRoofed = buildings.filter(
    (b) => b.archetype === 'balcony_apartment' || b.archetype === 'glass_tower' || b.archetype === 'civic_colonnade'
  );
  if (flatRoofed.length > 0) {
    const hvacGeo = new THREE.BoxGeometry(2.6, 1.35, 2.0);
    const hvacMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.52, metalness: 0.65 });
    const hvacInst = new THREE.InstancedMesh(hvacGeo, hvacMat, flatRoofed.length);

    const solarGeo = new THREE.BoxGeometry(3.8, 0.12, 2.2);
    const solarMat = new THREE.MeshStandardMaterial({ color: 0x172554, roughness: 0.18, metalness: 0.78 });
    const solarInst = new THREE.InstancedMesh(solarGeo, solarMat, flatRoofed.length);

    flatRoofed.forEach((b, i) => {
      _euler.set(0, b.yawRad, 0);
      _quat.setFromEuler(_euler);
      const roofY = b.y + b.heightM + 0.85;
      _partOffset.set(-b.widthM * 0.18, 0.65, -b.depthM * 0.15).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, roofY + _partOffset.y, b.z + _partOffset.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      hvacInst.setMatrixAt(i, _mat4);

      _euler.set(0.28, b.yawRad, 0);
      _partQuat.setFromEuler(_euler);
      _partOffset.set(b.widthM * 0.18, 0.55, b.depthM * 0.14).applyQuaternion(_quat);
      _pos.set(b.x + _partOffset.x, roofY + _partOffset.y, b.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      solarInst.setMatrixAt(i, _mat4);
    });
    [hvacInst, solarInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  return { group: grp, facadeMaterials };
}

function buildTownParks(
  parks: ParkPlazaSpec[],
  sidewalkTex: THREE.Texture,
  pbrSuite?: PbrMaterialSuite
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'TownParks';
  if (parks.length === 0) return grp;

  const stoneMat = new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.88, metalness: 0.04 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('stone', stoneMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.75,
    });
  }
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3b6e3f, roughness: 0.9 });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.14,
    metalness: 0.25,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.35,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3d7a47, roughness: 0.82 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0xb07c50, roughness: 0.78 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('wood', benchMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.8,
    });
  }

  const pCount = parks.length;
  const lawnInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1.06, 5.0, 24), grassMat, pCount);
  const plazaInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(24, 25, 0.45, 8), stoneMat, pCount);
  const basinInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(6.8, 7.2, 1.1, 20), stoneMat, pCount);
  const fountainWaterInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(6.0, 6.0, 0.2, 20), waterMat, pCount);
  const benchInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 0.8, 1.1), benchMat, pCount * 8);
  const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.65, 4.8, 7), trunkMat, pCount * 8);
  const canopyInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(3.6, 1), leafMat, pCount * 8);
  lawnInst.receiveShadow = true;
  plazaInst.receiveShadow = true;
  basinInst.receiveShadow = true;

  parks.forEach((park, pIdx) => {
    _quat.identity();
    _pos.set(park.x, park.y - 2.5, park.z);
    _scale.set(park.radiusM, 1, park.radiusM);
    _mat4.compose(_pos, _quat, _scale);
    lawnInst.setMatrixAt(pIdx, _mat4);

    _scale.set(1, 1, 1);
    _pos.set(park.x, park.y + 0.22, park.z);
    _mat4.compose(_pos, _quat, _scale);
    plazaInst.setMatrixAt(pIdx, _mat4);

    _pos.set(park.x, park.y + 0.8, park.z);
    _mat4.compose(_pos, _quat, _scale);
    basinInst.setMatrixAt(pIdx, _mat4);

    _pos.set(park.x, park.y + 1.3, park.z);
    _mat4.compose(_pos, _quat, _scale);
    fountainWaterInst.setMatrixAt(pIdx, _mat4);

    for (let i = 0; i < 8; i++) {
      const slot = pIdx * 8 + i;
      const ang = (i / 8) * Math.PI * 2;
      const bx = park.x + Math.cos(ang) * 18.5;
      const bz = park.z + Math.sin(ang) * 18.5;
      _euler.set(0, -ang + Math.PI * 0.5, 0);
      _partQuat.setFromEuler(_euler);
      _pos.set(bx, park.y + 0.75, bz);
      _mat4.compose(_pos, _partQuat, _scale);
      benchInst.setMatrixAt(slot, _mat4);

      const tx = park.x + Math.cos(ang + 0.35) * 30;
      const tz = park.z + Math.sin(ang + 0.35) * 30;
      _pos.set(tx, park.y + 2.5, tz);
      _mat4.compose(_pos, _quat, _scale);
      trunkInst.setMatrixAt(slot, _mat4);

      _pos.set(tx, park.y + 6.2, tz);
      _mat4.compose(_pos, _quat, _scale);
      canopyInst.setMatrixAt(slot, _mat4);
    }
  });

  [lawnInst, plazaInst, basinInst, fountainWaterInst, benchInst, trunkInst, canopyInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });

  return grp;
}

function buildCoastalResortStructures(
  facilities: CoastalFacilitySpec[],
  woodDeckTex: THREE.Texture,
  bambooCanopyTex: THREE.Texture,
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
): { group: THREE.Group; mooredBoats: THREE.Group[]; hotelWindowMat: THREE.MeshStandardMaterial } {
  const grp = new THREE.Group();
  grp.name = 'CoastalTouristResort';
  const mooredBoats: THREE.Group[] = [];

  const woodMat = new THREE.MeshStandardMaterial({ map: woodDeckTex, roughness: 0.78, metalness: 0.04 });
  const timberPostMat = new THREE.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.88 });
  const bambooMat = new THREE.MeshStandardMaterial({ map: bambooCanopyTex, roughness: 0.72, side: THREE.DoubleSide });
  const whiteStuccoMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.65 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e3a4c, roughness: 0.16, metalness: 0.45 });
  const lifeguardMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
  const redAccentMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.52 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('wood', woodMat, { albedo: true, normal: true, roughness: true, normalScale: 0.85 });
    pbrSuite.bindMaterial('wood', timberPostMat, { albedo: false, normal: true, roughness: true, normalScale: 0.8 });
    pbrSuite.bindMaterial('roof_tile', redAccentMat, { albedo: true, normal: true, roughness: true, normalScale: 0.85 });
  }

  const decks = facilities.filter((f) => f.kind === 'boardwalk_deck' || f.kind === 'island_deck');
  if (decks.length > 0) {
    const deckGeo = new THREE.BoxGeometry(1, 1, 1);
    const deckInst = new THREE.InstancedMesh(deckGeo, woodMat, decks.length);
    deckInst.receiveShadow = true;

    const pilingGeo = new THREE.CylinderGeometry(0.28, 0.3, 1, 6);
    const pilingInst = new THREE.InstancedMesh(pilingGeo, timberPostMat, decks.length * 4);

    decks.forEach((d, i) => {
      _euler.set(0, d.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(d.x, d.y + 0.02, d.z);
      _scale.set(d.widthM, 0.45, d.depthM);
      _mat4.compose(_pos, _quat, _scale);
      deckInst.setMatrixAt(i, _mat4);

      const corners = [
        [-d.widthM * 0.42, -d.depthM * 0.42],
        [d.widthM * 0.42, -d.depthM * 0.42],
        [-d.widthM * 0.42, d.depthM * 0.42],
        [d.widthM * 0.42, d.depthM * 0.42],
      ];
      corners.forEach(([cx, cz], ci) => {
        _partOffset.set(cx, -2.55, cz).applyQuaternion(_quat).add(_pos);
        _scale.set(1, 5.5, 1);
        _mat4.compose(_partOffset, _quat, _scale);
        pilingInst.setMatrixAt(i * 4 + ci, _mat4);
      });
    });
    deckInst.instanceMatrix.needsUpdate = true;
    deckInst.computeBoundingSphere();
    pilingInst.instanceMatrix.needsUpdate = true;
    pilingInst.computeBoundingSphere();
    grp.add(deckInst, pilingInst);
  }

  const umbrellas = facilities.filter((f) => f.kind === 'umbrella_set');
  if (umbrellas.length > 0) {
    const canopyGeo = new THREE.ConeGeometry(2.35, 0.85, 8);
    const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, umbrellas.length);
    canopyInst.castShadow = !isSoftwareGl;

    const poleGeo = new THREE.CylinderGeometry(0.08, 0.09, 3.2, 6);
    const poleInst = new THREE.InstancedMesh(poleGeo, timberPostMat, umbrellas.length);

    const loungerGeo = new THREE.BoxGeometry(0.95, 0.35, 2.15);
    const loungerMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });
    const loungerInst = new THREE.InstancedMesh(loungerGeo, loungerMat, umbrellas.length * 2);

    umbrellas.forEach((u, i) => {
      _euler.set(0, u.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(u.x, u.y + 2.55, u.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      canopyInst.setMatrixAt(i, _mat4);
      canopyInst.setColorAt(i, _color.set(u.colorHex));

      _pos.set(u.x, u.y + 1.25, u.z);
      _mat4.compose(_pos, _quat, _scale);
      poleInst.setMatrixAt(i, _mat4);

      for (const side of [-1, 1]) {
        const lIdx = i * 2 + (side < 0 ? 0 : 1);
        _partOffset.set(side * 1.15, 0.25, 0).applyQuaternion(_quat);
        _partOffset.x += u.x;
        _partOffset.y += u.y;
        _partOffset.z += u.z;
        _mat4.compose(_partOffset, _quat, _scale);
        loungerInst.setMatrixAt(lIdx, _mat4);
      }
    });

    [canopyInst, poleInst, loungerInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  const venues = facilities.filter((f) => f.kind === 'beach_cafe' || f.kind === 'beach_shop');
  if (venues.length > 0) {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const vPlinthInst = new THREE.InstancedMesh(unitBox, timberPostMat, venues.length);
    const vDeckInst = new THREE.InstancedMesh(unitBox, woodMat, venues.length);

    const cafes = venues.filter((v) => v.kind === 'beach_cafe');
    const shops = venues.filter((v) => v.kind === 'beach_shop');

    venues.forEach((v, i) => {
      _euler.set(0, v.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(v.x, v.y - 2.75, v.z);
      _scale.set(v.widthM + 1.5, 5.5, v.depthM + 1.5);
      _mat4.compose(_pos, _quat, _scale);
      vPlinthInst.setMatrixAt(i, _mat4);

      _pos.set(v.x, v.y + 0.22, v.z);
      _scale.set(v.widthM + 1.2, 0.45, v.depthM + 1.2);
      _mat4.compose(_pos, _quat, _scale);
      vDeckInst.setMatrixAt(i, _mat4);
    });
    [vPlinthInst, vDeckInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });

    if (cafes.length > 0) {
      const cafeCanopyGeo = new THREE.ConeGeometry(1, 1, 4);
      cafeCanopyGeo.rotateY(Math.PI * 0.25);
      const cafeCoreInst = new THREE.InstancedMesh(unitBox, whiteStuccoMat, cafes.length);
      const cafeGlassInst = new THREE.InstancedMesh(unitBox, glassMat, cafes.length);
      const cafeCanopyInst = new THREE.InstancedMesh(cafeCanopyGeo, bambooMat, cafes.length);
      cafeCanopyInst.castShadow = !isSoftwareGl;

      cafes.forEach((v, i) => {
        _euler.set(0, v.yawRad, 0);
        _quat.setFromEuler(_euler);
        _partOffset.set(-v.widthM * 0.16, 2.2, 0).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
        _scale.set(v.widthM * 0.48, 3.2, v.depthM * 0.48);
        _mat4.compose(_pos, _quat, _scale);
        cafeCoreInst.setMatrixAt(i, _mat4);

        _partOffset.set(-v.widthM * 0.16, 2.1, 0).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
        _scale.set(v.widthM * 0.5, 2.2, v.depthM * 0.5);
        _mat4.compose(_pos, _quat, _scale);
        cafeGlassInst.setMatrixAt(i, _mat4);

        const canopyR = Math.max(v.widthM, v.depthM) * 0.72;
        _pos.set(v.x, v.y + 5.4, v.z);
        _scale.set(canopyR, 2.3, canopyR);
        _mat4.compose(_pos, _quat, _scale);
        cafeCanopyInst.setMatrixAt(i, _mat4);
      });
      [cafeCoreInst, cafeGlassInst, cafeCanopyInst].forEach((inst) => {
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        grp.add(inst);
      });
    }

    if (shops.length > 0) {
      const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
      const shopBodyInst = new THREE.InstancedMesh(unitBox, whiteStuccoMat, shops.length);
      const shopWinInst = new THREE.InstancedMesh(unitBox, glassMat, shops.length);
      const shopAwningInst = new THREE.InstancedMesh(unitBox, awningMat, shops.length);

      shops.forEach((v, i) => {
        _euler.set(0, v.yawRad, 0);
        _quat.setFromEuler(_euler);

        _pos.set(v.x, v.y + 2.4, v.z);
        _scale.set(v.widthM * 0.85, 3.6, v.depthM * 0.8);
        _mat4.compose(_pos, _quat, _scale);
        shopBodyInst.setMatrixAt(i, _mat4);

        _pos.set(v.x, v.y + 2.2, v.z);
        _scale.set(v.widthM * 0.87, 1.8, v.depthM * 0.82);
        _mat4.compose(_pos, _quat, _scale);
        shopWinInst.setMatrixAt(i, _mat4);

        _pos.set(v.x, v.y + 4.35, v.z);
        _scale.set(v.widthM * 1.05, 0.45, v.depthM * 1.05);
        _mat4.compose(_pos, _quat, _scale);
        shopAwningInst.setMatrixAt(i, _mat4);
        shopAwningInst.setColorAt(i, _color.set(v.colorHex));
      });
      [shopBodyInst, shopWinInst, shopAwningInst].forEach((inst) => {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        grp.add(inst);
      });
    }
  }

  const towers = facilities.filter((f) => f.kind === 'lifeguard_tower');
  if (towers.length > 0) {
    const tLegInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 5.2, 0.28), timberPostMat, towers.length * 4);
    const tPlatInst = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 0.4, 4.2), woodMat, towers.length);
    const tCabinInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.1, 2.5, 3.1), lifeguardMat, towers.length);
    const tRoofGeo = new THREE.ConeGeometry(2.8, 1.25, 4);
    tRoofGeo.rotateY(Math.PI * 0.25);
    const tRoofInst = new THREE.InstancedMesh(tRoofGeo, redAccentMat, towers.length);

    towers.forEach((t, i) => {
      _euler.set(0, t.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      let legSub = 0;
      for (const sx of [-1.6, 1.6]) {
        for (const sz of [-1.6, 1.6]) {
          _partOffset.set(sx, 1.2, sz).applyQuaternion(_quat);
          _pos.set(t.x + _partOffset.x, t.y + _partOffset.y, t.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          tLegInst.setMatrixAt(i * 4 + legSub++, _mat4);
        }
      }
      _pos.set(t.x, t.y + 3.7, t.z);
      _mat4.compose(_pos, _quat, _scale);
      tPlatInst.setMatrixAt(i, _mat4);

      _pos.set(t.x, t.y + 5.1, t.z);
      _mat4.compose(_pos, _quat, _scale);
      tCabinInst.setMatrixAt(i, _mat4);

      _pos.set(t.x, t.y + 6.9, t.z);
      _mat4.compose(_pos, _quat, _scale);
      tRoofInst.setMatrixAt(i, _mat4);
    });
    [tLegInst, tPlatInst, tCabinInst, tRoofInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // Landscaped Stone Coastal Promenade esplanade behind timber boardwalk
  const promenades = facilities.filter((f) => f.kind === 'coastal_promenade');
  if (promenades.length > 0) {
    const promGeo = new THREE.BoxGeometry(1, 1, 1);
    const promMat = new THREE.MeshStandardMaterial({
      color: 0xd6cfc2,
      roughness: 0.86,
      metalness: 0.03,
    });
    if (pbrSuite) {
      pbrSuite.bindMaterial('stone', promMat, {
        albedo: true,
        normal: true,
        roughness: true,
        normalScale: 0.75,
      });
    }
    const promInst = new THREE.InstancedMesh(promGeo, promMat, promenades.length);
    promInst.receiveShadow = true;

    const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.85, 8);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.7 });
    const bollardInst = new THREE.InstancedMesh(bollardGeo, bollardMat, promenades.length * 2);

    promenades.forEach((pr, i) => {
      _euler.set(0, pr.yawRad, 0);
      _quat.setFromEuler(_euler);
      _pos.set(pr.x, pr.y - 1.4, pr.z);
      _scale.set(pr.widthM, 3.2, pr.depthM);
      _mat4.compose(_pos, _quat, _scale);
      promInst.setMatrixAt(i, _mat4);

      for (const side of [-1, 1]) {
        _partOffset.set(-pr.widthM * 0.44, 0.62, side * pr.depthM * 0.34).applyQuaternion(_quat);
        _pos.set(pr.x + _partOffset.x, pr.y + _partOffset.y, pr.z + _partOffset.z);
        _scale.set(1, 1, 1);
        _mat4.compose(_pos, _quat, _scale);
        bollardInst.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), _mat4);
      }
    });
    promInst.instanceMatrix.needsUpdate = true;
    promInst.computeBoundingSphere();
    bollardInst.instanceMatrix.needsUpdate = true;
    bollardInst.computeBoundingSphere();
    grp.add(promInst, bollardInst);
  }

  // Multi-story Coastal Resort Hotels with ocean terraces, glass balconies & pool courtyards
  const hotels = facilities.filter((f) => f.kind === 'resort_hotel');
  const hotelWindowMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a4c,
    emissive: new THREE.Color(0xffd584),
    emissiveIntensity: 0,
    roughness: 0.14,
    metalness: 0.68,
  });
  const hotelPoolMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    roughness: 0.12,
    metalness: 0.15,
  });
  const hotelPlinthMat = new THREE.MeshStandardMaterial({ color: 0xaab0b8, roughness: 0.88 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('stone', hotelPlinthMat, {
      albedo: false,
      normal: true,
      roughness: true,
      normalScale: 0.65,
    });
  }
  for (const h of hotels) {
    const hGrp = new THREE.Group();
    hGrp.position.set(h.x, h.y, h.z);
    hGrp.rotation.y = h.yawRad;

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(h.widthM + 3.0, 6.5, h.depthM + 3.0),
      hotelPlinthMat
    );
    plinth.position.y = -3.2;
    hGrp.add(plinth);

    const bodyMat = new THREE.MeshStandardMaterial({ color: h.colorHex, roughness: 0.64 });
    const mainTower = new THREE.Mesh(
      new THREE.BoxGeometry(h.widthM * 0.82, h.heightM, h.depthM * 0.84),
      bodyMat
    );
    mainTower.position.y = h.heightM * 0.5;
    mainTower.castShadow = !isSoftwareGl;
    mainTower.receiveShadow = true;
    hGrp.add(mainTower);

    // 5 wrap-around glazed terrace balcony bands (instanced per hotel)
    const bandInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(h.widthM * 0.86, 1.8, h.depthM * 0.88),
      hotelWindowMat,
      5
    );
    const slabInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(h.widthM * 0.92, 0.35, h.depthM * 0.94),
      whiteStuccoMat,
      5
    );
    _quat.identity();
    _scale.set(1, 1, 1);
    for (let fl = 1; fl <= 5; fl++) {
      const fy = fl * (h.heightM / 6);
      _pos.set(0, fy, 0);
      _mat4.compose(_pos, _quat, _scale);
      bandInst.setMatrixAt(fl - 1, _mat4);
      _pos.set(0, fy - 1.05, 0);
      _mat4.compose(_pos, _quat, _scale);
      slabInst.setMatrixAt(fl - 1, _mat4);
    }
    bandInst.instanceMatrix.needsUpdate = true;
    slabInst.instanceMatrix.needsUpdate = true;
    bandInst.computeBoundingSphere();
    slabInst.computeBoundingSphere();
    hGrp.add(bandInst, slabInst);

    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(h.widthM * 0.55, 2.8, h.depthM * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x0e8a9e, roughness: 0.38, metalness: 0.25 })
    );
    crown.position.y = h.heightM + 1.4;
    hGrp.add(crown);

    // Sea-facing courtyard turquoise pool basin
    const pool = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.24, h.depthM * 0.62), hotelPoolMat);
    pool.position.set(h.widthM * 0.44, 0.14, 0);
    hGrp.add(pool);

    grp.add(hGrp);
  }

  // Beach Volleyball Courts (instanced across all courts)
  const volleyballCourts = facilities.filter((f) => f.kind === 'beach_volleyball');
  if (volleyballCourts.length > 0) {
    const netMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, side: THREE.DoubleSide });
    const courtSandMat = new THREE.MeshStandardMaterial({ color: 0xf1d6a1, roughness: 0.95 });
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const basePadInst = new THREE.InstancedMesh(unitBox, courtSandMat, volleyballCourts.length);
    const lineTapeInst = new THREE.InstancedMesh(unitBox, whiteStuccoMat, volleyballCourts.length);
    const innerSandInst = new THREE.InstancedMesh(unitBox, courtSandMat, volleyballCourts.length);
    const postInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.12, 2.8, 8), timberPostMat, volleyballCourts.length * 2);
    const netInst = new THREE.InstancedMesh(unitBox, netMat, volleyballCourts.length);

    volleyballCourts.forEach((vc, i) => {
      _euler.set(0, vc.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(vc.x, vc.y - 0.98, vc.z);
      _scale.set(vc.widthM, 2.2, vc.depthM);
      _mat4.compose(_pos, _quat, _scale);
      basePadInst.setMatrixAt(i, _mat4);

      _pos.set(vc.x, vc.y + 0.13, vc.z);
      _scale.set(vc.widthM - 1.4, 0.08, vc.depthM - 1.4);
      _mat4.compose(_pos, _quat, _scale);
      lineTapeInst.setMatrixAt(i, _mat4);

      _pos.set(vc.x, vc.y + 0.14, vc.z);
      _scale.set(vc.widthM - 1.7, 0.10, vc.depthM - 1.7);
      _mat4.compose(_pos, _quat, _scale);
      innerSandInst.setMatrixAt(i, _mat4);

      _pos.set(vc.x, vc.y + 2.15, vc.z);
      _scale.set(0.1, 1.15, vc.depthM * 0.9);
      _mat4.compose(_pos, _quat, _scale);
      netInst.setMatrixAt(i, _mat4);

      _scale.set(1, 1, 1);
      [-1, 1].forEach((sideSign, sIdx) => {
        _partOffset.set(0, 1.4, sideSign * vc.depthM * 0.46).applyQuaternion(_quat);
        _pos.set(vc.x + _partOffset.x, vc.y + _partOffset.y, vc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        postInst.setMatrixAt(i * 2 + sIdx, _mat4);
      });
    });

    [basePadInst, lineTapeInst, innerSandInst, postInst, netInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // VIP Coastal Cabana Rows (instanced 3 timber-framed draped linen cabanas per bay)
  const cabanas = facilities.filter((f) => f.kind === 'cabana_row');
  if (cabanas.length > 0) {
    const cbDeckInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), woodMat, cabanas.length);
    const cbPostInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 2.9, 0.18), timberPostMat, cabanas.length * 12);
    const cbRoofGeo = new THREE.ConeGeometry(2.8, 0.9, 4);
    cbRoofGeo.rotateY(Math.PI * 0.25);
    const cbRoofMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.68 });
    if (pbrSuite) {
      pbrSuite.bindMaterial('roof_tile', cbRoofMat, {
        albedo: false,
        normal: true,
        roughness: true,
        normalScale: 0.55,
      });
    }
    const cbRoofInst = new THREE.InstancedMesh(cbRoofGeo, cbRoofMat, cabanas.length * 3);

    cabanas.forEach((cb, i) => {
      _euler.set(0, cb.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(cb.x, cb.y - 1.42, cb.z);
      _scale.set(cb.widthM, 3.2, cb.depthM);
      _mat4.compose(_pos, _quat, _scale);
      cbDeckInst.setMatrixAt(i, _mat4);

      _scale.set(1, 1, 1);
      let postSub = 0;
      let roofSub = 0;
      for (let k = -1; k <= 1; k++) {
        const ox = k * (cb.widthM * 0.31);
        for (const sx of [-1.8, 1.8]) {
          for (const sz of [-1.9, 1.9]) {
            _partOffset.set(ox + sx, 1.55, sz).applyQuaternion(_quat);
            _pos.set(cb.x + _partOffset.x, cb.y + _partOffset.y, cb.z + _partOffset.z);
            _mat4.compose(_pos, _quat, _scale);
            cbPostInst.setMatrixAt(i * 12 + postSub++, _mat4);
          }
        }
        _partOffset.set(ox, 3.35, 0).applyQuaternion(_quat);
        _pos.set(cb.x + _partOffset.x, cb.y + _partOffset.y, cb.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        cbRoofInst.setMatrixAt(i * 3 + roofSub++, _mat4);
      }
    });
    [cbDeckInst, cbPostInst, cbRoofInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      grp.add(inst);
    });
  }

  // Marina Piers + Tourist Piers with finger docks, yachts, and tall-masted sailboats
  const piers = facilities.filter((f) => f.kind === 'tourist_pier' || f.kind === 'marina_pier');
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const boatStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 });
  const yachtHullMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.18 });
  const yachtRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42 });
  const sailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, side: THREE.DoubleSide });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.78 });

  if (piers.length > 0) {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const pierDeckTransforms: THREE.Matrix4[] = [];
    const pierPostTransforms: THREE.Matrix4[] = [];

    for (const p of piers) {
      _euler.set(0, p.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(p.x, p.y + 0.2, p.z);
      _scale.set(p.widthM, 0.55, p.depthM);
      pierDeckTransforms.push(new THREE.Matrix4().compose(_pos, _quat, _scale));

      _scale.set(1, 1, 1);
      const numPairs = Math.max(3, Math.floor(p.widthM / 7));
      for (let k = 0; k <= numPairs; k++) {
        const px = -p.widthM * 0.46 + (k / numPairs) * p.widthM * 0.92;
        for (const sz of [-p.depthM * 0.42, p.depthM * 0.42]) {
          _partOffset.set(px, -3.5, sz).applyQuaternion(_quat);
          _pos.set(p.x + _partOffset.x, p.y + _partOffset.y, p.z + _partOffset.z);
          pierPostTransforms.push(new THREE.Matrix4().compose(_pos, _quat, _scale));
        }
      }

      if (p.kind === 'marina_pier') {
        _partOffset.set(p.widthM * 0.48, 0.2, 0).applyQuaternion(_quat);
        _pos.set(p.x + _partOffset.x, p.y + _partOffset.y, p.z + _partOffset.z);
        _scale.set(6.5, 0.55, 42);
        pierDeckTransforms.push(new THREE.Matrix4().compose(_pos, _quat, _scale));

        for (const fOff of [-15, 15]) {
          _partOffset.set(p.widthM * 0.14, 0.18, fOff).applyQuaternion(_quat);
          _pos.set(p.x + _partOffset.x, p.y + _partOffset.y, p.z + _partOffset.z);
          _scale.set(18, 0.48, 3.6);
          pierDeckTransforms.push(new THREE.Matrix4().compose(_pos, _quat, _scale));
        }
      }
    }

    const pierDeckInst = new THREE.InstancedMesh(unitBox, woodMat, pierDeckTransforms.length);
    pierDeckTransforms.forEach((m, i) => pierDeckInst.setMatrixAt(i, m));
    pierDeckInst.instanceMatrix.needsUpdate = true;
    pierDeckInst.computeBoundingSphere();

    const pierPostGeo = new THREE.CylinderGeometry(0.32, 0.34, 9.5, 7);
    const pierPostInst = new THREE.InstancedMesh(pierPostGeo, timberPostMat, pierPostTransforms.length);
    pierPostTransforms.forEach((m, i) => pierPostInst.setMatrixAt(i, m));
    pierPostInst.instanceMatrix.needsUpdate = true;
    pierPostInst.computeBoundingSphere();
    grp.add(pierDeckInst, pierPostInst);
  }

  for (const p of piers) {
    if (p.kind === 'marina_pier') {
      // Moored sailboats + motor yachts in the marina slips (animated independently in update())
      const boatOffsets = [
        { dx: p.widthM * 0.18, dz: -8.5, yaw: 0.1, isSail: true },
        { dx: p.widthM * 0.18, dz: 8.5, yaw: -0.08, isSail: false },
        { dx: p.widthM * 0.34, dz: -22.5, yaw: 0.14, isSail: false },
        { dx: p.widthM * 0.34, dz: 22.5, yaw: -0.12, isSail: true },
      ];
      for (const bo of boatOffsets) {
        const boat = new THREE.Group();
        const hull = new THREE.Mesh(
          new THREE.BoxGeometry(8.6, 1.4, 3.0),
          bo.isSail ? boatHullMat : yachtHullMat
        );
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(8.1, 0.35, 3.1),
          bo.isSail ? boatStripeMat : yachtRedMat
        );
        stripe.position.y = 0.38;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.2, 2.1), glassMat);
        cabin.position.set(-0.6, 1.05, 0);
        boat.add(hull, stripe, cabin);

        if (bo.isSail) {
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 9.2, 7), mastMat);
          mast.position.set(0.4, 5.2, 0);
          const sail = new THREE.Mesh(new THREE.ConeGeometry(2.6, 7.6, 3), sailMat);
          sail.scale.set(0.08, 1.0, 1.25);
          sail.position.set(-0.8, 5.2, 0);
          boat.add(mast, sail);
        }
        boat.position.set(p.x + bo.dx, 0.2, p.z + bo.dz);
        boat.rotation.y = p.yawRad + bo.yaw;
        mooredBoats.push(boat);
        grp.add(boat);
      }
    } else {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 2.6), boatHullMat);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.35, 2.7), boatStripeMat);
      stripe.position.y = 0.35;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 1.9), glassMat);
      cabin.position.set(-0.5, 1.0, 0);
      boat.add(hull, stripe, cabin);
      boat.position.set(p.x + p.widthM * 0.28, 0.2, p.z + p.depthM * 0.95);
      boat.rotation.y = p.yawRad + 0.15;
      mooredBoats.push(boat);
      grp.add(boat);
    }
  }

  return { group: grp, mooredBoats, hotelWindowMat };
}

function buildHilltopCommTower(
  spec: CommTowerSpec,
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
) {
  const grp = new THREE.Group();
  grp.name = 'HilltopCommunicationTower';
  grp.position.set(spec.x, spec.y, spec.z);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa4acb4, roughness: 0.9, metalness: 0.05 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('concrete', concreteMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.75,
    });
  }
  const gravelMat = new THREE.MeshStandardMaterial({ color: 0x716c63, roughness: 0.94 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.82 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.22, side: THREE.DoubleSide });
  const shelterMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.65, metalness: 0.15 });
  const antennaMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.35 });

  // Anchored concrete compound pad with -6m hillside skirt
  const padMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.padRadiusM, spec.padRadiusM + 1.4, 6.6, 16),
    concreteMat
  );
  padMesh.position.y = -3.2;
  padMesh.receiveShadow = true;
  grp.add(padMesh);

  const gravelYard = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.padRadiusM - 0.8, spec.padRadiusM - 0.7, 0.2, 16),
    gravelMat
  );
  gravelYard.position.y = 0.08;
  gravelYard.receiveShadow = true;
  grp.add(gravelYard);

  // Base equipment telecom shelter cabin
  const shelter = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.2, 4.2), shelterMat);
  shelter.position.set(spec.padRadiusM * 0.46, 1.7, spec.padRadiusM * 0.38);
  shelter.castShadow = !isSoftwareGl;
  shelter.receiveShadow = true;
  grp.add(shelter);

  // 4-leg galvanized steel-lattice tapered structure + K-bracing Tiers
  const H = spec.heightM;
  const baseHalf = 3.6;
  const topHalf = 0.85;
  const tiers = 8;
  const steelParts: THREE.BufferGeometry[] = [];
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let t = 0; t < tiers; t++) {
    const f0 = t / tiers;
    const f1 = (t + 1) / tiers;
    const y0 = 0.15 + f0 * H;
    const y1 = 0.15 + f1 * H;
    const r0 = baseHalf + (topHalf - baseHalf) * f0;
    const r1 = baseHalf + (topHalf - baseHalf) * f1;
    const legThick = 0.34 - f0 * 0.14;
    const braceThick = 0.16 - f0 * 0.05;

    for (let c = 0; c < 4; c++) {
      const [sx0, sz0] = corners[c];
      const [sx1, sz1] = corners[(c + 1) % 4];

      // Tapered battered corner leg segment
      steelParts.push(
        makeStrutSegmentGeo(sx0 * r0, y0, sz0 * r0, sx0 * r1, y1, sz0 * r1, legThick, legThick)
      );
      // Horizontal perimeter girt
      steelParts.push(
        makeStrutSegmentGeo(sx0 * r1, y1, sz0 * r1, sx1 * r1, y1, sz1 * r1, braceThick * 1.15, braceThick * 1.15)
      );
      // K-bracing diagonals on each tower face
      const midX = (sx0 + sx1) * 0.5 * r1;
      const midZ = (sz0 + sz1) * 0.5 * r1;
      steelParts.push(makeStrutSegmentGeo(sx0 * r0, y0, sz0 * r0, midX, y1, midZ, braceThick, braceThick));
      steelParts.push(makeStrutSegmentGeo(sx1 * r0, y0, sz1 * r0, midX, y1, midZ, braceThick, braceThick));
    }
  }

  // Upper maintenance catwalk platforms + safety railings
  for (const frac of [0.56, 0.84]) {
    const py = 0.15 + frac * H;
    const pr = baseHalf + (topHalf - baseHalf) * frac + 1.35;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, 0.28, 8), steelMat);
    deck.position.y = py;
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(pr + 0.08, pr + 0.08, 0.95, 8, 1, true), steelMat);
    rail.position.y = py + 0.62;
    grp.add(deck, rail);
  }

  const mergedLattice = mergeGeometries(steelParts, false);
  steelParts.forEach((g) => g.dispose());
  if (mergedLattice) {
    const latticeMesh = new THREE.Mesh(mergedLattice, steelMat);
    latticeMesh.castShadow = !isSoftwareGl;
    grp.add(latticeMesh);
  }

  // 3 Parabolic microwave backhaul dishes
  const dishAngles = [0.25, 2.35, -1.65];
  dishAngles.forEach((ang, idx) => {
    const frac = idx === 2 ? 0.86 : 0.62;
    const py = 0.15 + frac * H + 1.1;
    const rad = (baseHalf + (topHalf - baseHalf) * frac) + 0.8;
    const dishGrp = new THREE.Group();
    dishGrp.position.set(Math.cos(ang) * rad, py, Math.sin(ang) * rad);
    dishGrp.rotation.y = -ang;
    const dish = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.65, 16, 1, true), dishMat);
    dish.rotation.z = -Math.PI * 0.5;
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.95, 8), steelMat);
    feed.rotation.z = Math.PI * 0.5;
    feed.position.x = 0.35;
    dishGrp.add(dish, feed);
    grp.add(dishGrp);
  });

  // 6 Vertical 5G / VHF sector panel antennas around upper ring
  for (let s = 0; s < 6; s++) {
    const ang = (s / 6) * Math.PI * 2;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.2, 0.56), antennaMat);
    panel.position.set(Math.cos(ang) * 1.45, 0.15 + H * 0.92, Math.sin(ang) * 1.45);
    panel.rotation.y = -ang;
    grp.add(panel);
  }

  // Central summit lightning arrestor mast + pulsing red aviation obstruction beacon
  const spireH = 8.5;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, spireH, 8), steelMat);
  spire.position.y = 0.15 + H + spireH * 0.5;
  grp.add(spire);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  const beaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), beaconMat);
  beaconMesh.position.y = 0.15 + H + spireH;
  const beaconHaloMat = new THREE.MeshBasicMaterial({
    color: 0xff4545,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beaconHalo = new THREE.Mesh(new THREE.SphereGeometry(1.75, 10, 8), beaconHaloMat);
  beaconHalo.position.copy(beaconMesh.position);
  grp.add(beaconMesh, beaconHalo);

  return { group: grp, beaconMat, beaconHaloMat };
}

function buildIslandLighthouse(
  spec: LighthouseSpec,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
) {
  const grp = new THREE.Group();
  grp.name = 'NorthernIslandLighthouse';
  grp.position.set(spec.x, spec.y, spec.z);

  const stripeTex = makeCanvasTexture(128, 512, maxAnisotropy, 1, 1, (ctx, w, h) => {
    const bands = 6;
    const bandH = h / bands;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#d92626';
      ctx.fillRect(0, i * bandH, w, bandH + 1);
    }
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    for (let y = 0; y < h; y += 16) {
      ctx.fillRect(0, y, w, 2);
    }
  });

  const rockPlinthMat = new THREE.MeshStandardMaterial({ color: 0x8f887d, roughness: 0.92, metalness: 0.04 });
  const keeperWallMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.72 });
  const keeperRoofMat = new THREE.MeshStandardMaterial({ color: 0xb65438, roughness: 0.74 });
  if (pbrSuite) {
    pbrSuite.bindMaterial('stone', rockPlinthMat, { albedo: true, normal: true, roughness: true, normalScale: 0.9 });
    pbrSuite.bindMaterial('stone', keeperWallMat, { albedo: false, normal: true, roughness: true, normalScale: 0.45 });
    pbrSuite.bindMaterial('roof_tile', keeperRoofMat, { albedo: true, normal: true, roughness: true, normalScale: 0.9 });
  }
  const keeperWinMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: new THREE.Color(0xffd27a),
    emissiveIntensity: 0,
    roughness: 0.2,
  });
  const towerMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.68, metalness: 0.04 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.75 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0x2b7a6b, roughness: 0.36, metalness: 0.55 });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.42,
    roughness: 0.08,
    metalness: 0.25,
  });
  const fresnelMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: new THREE.Color(0xffd066),
    emissiveIntensity: 1.6,
    roughness: 0.15,
  });

  // Anchored octagonal basalt masonry plinth foundation (-7.5m into steep island slope)
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.baseRadiusM * 2.1, spec.baseRadiusM * 2.45, 9.0, 12),
    rockPlinthMat
  );
  plinth.position.y = -4.2;
  plinth.receiveShadow = true;
  grp.add(plinth);

  // Keeper's whitewashed stone cottage + pitched terracotta roof beside tower base
  const cottage = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.8, 5.4), keeperWallMat);
  cottage.position.set(-spec.baseRadiusM * 1.15, 2.1, 2.8);
  cottage.castShadow = !isSoftwareGl;
  cottage.receiveShadow = true;
  const cottageRoof = new THREE.Mesh(new THREE.ConeGeometry(4.9, 2.1, 4), keeperRoofMat);
  cottageRoof.rotation.y = Math.PI * 0.25;
  cottageRoof.position.set(cottage.position.x, 5.0, cottage.position.z);
  const cottageWin = new THREE.Mesh(new THREE.BoxGeometry(7.35, 1.2, 5.55), keeperWinMat);
  cottageWin.position.set(cottage.position.x, 2.25, cottage.position.z);
  grp.add(cottage, cottageRoof, cottageWin);

  // Tall, slender red-and-white striped tapered masonry shaft
  const shaftH = spec.heightM * 0.80;
  const rBot = spec.baseRadiusM;
  const rTop = spec.baseRadiusM * 0.50;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, shaftH, 24), towerMat);
  shaft.position.y = shaftH * 0.5 + 0.25;
  shaft.castShadow = !isSoftwareGl;
  shaft.receiveShadow = true;
  grp.add(shaft);

  // Corbeled gallery deck & perimeter iron railing
  const galleryY = shaftH + 0.25;
  const galleryR = rTop * 1.48;
  const galleryCorbel = new THREE.Mesh(
    new THREE.CylinderGeometry(galleryR, rTop * 1.02, 1.5, 20),
    ironMat
  );
  galleryCorbel.position.y = galleryY + 0.45;
  const galleryRail = new THREE.Mesh(
    new THREE.CylinderGeometry(galleryR - 0.08, galleryR - 0.08, 1.15, 20, 1, true),
    ironMat
  );
  galleryRail.position.y = galleryY + 1.65;
  grp.add(galleryCorbel, galleryRail);

  // Glazed dark-iron lantern room & glowing rotating Fresnel optical drum
  const lanternY = galleryY + 1.2;
  const lanternH = 4.6;
  const lanternR = rTop * 0.94;
  const glassDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(lanternR, lanternR, lanternH, 16),
    lanternGlassMat
  );
  glassDrum.position.y = lanternY + lanternH * 0.5;
  const fresnelDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(lanternR * 0.54, lanternR * 0.54, lanternH * 0.58, 12),
    fresnelMat
  );
  fresnelDrum.position.y = lanternY + lanternH * 0.5;
  grp.add(glassDrum, fresnelDrum);

  // Verdigris copper dome cupola + finial rod
  const domeY = lanternY + lanternH;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(lanternR * 1.06, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    copperMat
  );
  dome.position.y = domeY;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 3.2, 8), ironMat);
  spire.position.y = domeY + lanternR * 0.95 + 1.4;
  grp.add(dome, spire);

  // Twin opposing 360-deg rotating additive volumetric searchlight beams
  const beamPivot = new THREE.Group();
  beamPivot.position.y = lanternY + lanternH * 0.5;
  const beamLen = 175;
  const beamGeo = new THREE.ConeGeometry(8.5, beamLen, 16, 1, true);
  beamGeo.translate(0, -beamLen * 0.5, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff1a8,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const beamA = new THREE.Mesh(beamGeo, beamMat);
  beamA.rotation.z = Math.PI * 0.5;
  beamA.renderOrder = 4;

  const beamB = new THREE.Mesh(beamGeo, beamMat);
  beamB.rotation.z = -Math.PI * 0.5;
  beamB.renderOrder = 4;

  beamPivot.add(beamA, beamB);
  grp.add(beamPivot);

  return { group: grp, stripeTex, beamPivot, beamMat, fresnelMat, keeperWinMat };
}

export function createUrbanAndCoastSystem(
  scenario: ScenarioDefinition,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  pbrSuite?: PbrMaterialSuite
): UrbanAndCoastSystem {
  const plan = generateWorldInfrastructure(scenario);
  const group = new THREE.Group();
  group.name = 'UrbanAndCoastalResortSystem';

  const textures = createProceduralTextures(maxAnisotropy);
  const disposables: Array<{ dispose: () => void }> = [
    textures.asphaltTex,
    textures.asphaltBumpTex,
    textures.concreteTex,
    textures.sidewalkTex,
    textures.crosswalkTex,
    textures.gravelTex,
    textures.woodDeckTex,
    textures.bambooCanopyTex,
    ...Object.values(textures.facadeMap),
    ...Object.values(textures.emissiveMap),
    textures.lampPoolTex,
    textures.headlightBeamTex,
  ];

  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltTex,
    bumpMap: textures.asphaltBumpTex,
    bumpScale: 0.06,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const sidewalkCurbMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkTex,
    roughness: 0.9,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bridgeSteelMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.42,
    metalness: 0.72,
  });
  const bridgeConcreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteTex,
    roughness: 0.86,
    metalness: 0.05,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.5,
    metalness: 0.65,
  });
  if (pbrSuite) {
    pbrSuite.bindMaterial('concrete', sidewalkCurbMat, {
      albedo: false,
      normal: true,
      roughness: true,
      normalScale: 0.65,
    });
    pbrSuite.bindMaterial('concrete', bridgeConcreteMat, {
      albedo: true,
      normal: true,
      roughness: true,
      normalScale: 0.7,
    });
  }
  disposables.push(roadMat, sidewalkCurbMat, bridgeSteelMat, bridgeConcreteMat, railMat);

  // Batch all road ribbons and sidewalk curbs into 1+1 merged static draw calls
  const pickableRoadMeshes: THREE.Mesh[] = [];
  const roadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];
  for (const road of plan.roads) {
    if (road.points.length < 2) continue;
    roadGeos.push(buildRoadRibbonGeometry(road));

    if (road.isBridge) {
      group.add(
        buildValleyArchBridgeDetails(
          road,
          plan.bridgeSpec,
          bridgeConcreteMat,
          bridgeSteelMat,
          railMat
        )
      );
    } else {
      curbGeos.push(buildCurbSkirtGeometry(road));
    }
  }
  if (roadGeos.length > 0) {
    const mergedRoadGeo = mergeGeometries(roadGeos, false);
    roadGeos.forEach((g) => g.dispose());
    if (mergedRoadGeo) {
      disposables.push(mergedRoadGeo);
      const mergedRoadMesh = new THREE.Mesh(mergedRoadGeo, roadMat);
      mergedRoadMesh.receiveShadow = true;
      pickableRoadMeshes.push(mergedRoadMesh);
      group.add(mergedRoadMesh);
    }
  }
  if (curbGeos.length > 0) {
    const mergedCurbGeo = mergeGeometries(curbGeos, false);
    curbGeos.forEach((g) => g.dispose());
    if (mergedCurbGeo) {
      disposables.push(mergedCurbGeo);
      const mergedCurbMesh = new THREE.Mesh(mergedCurbGeo, sidewalkCurbMat);
      mergedCurbMesh.receiveShadow = true;
      group.add(mergedCurbMesh);
    }
  }

  // Flat concrete block foundation pads under stepped town blocks (soil strictly 0.15m below)
  const terracePadsGrp = buildBlockTerracePads(plan.blockTerraces, textures.concreteTex, pbrSuite);
  const roundaboutsGrp = buildRoundaboutPlazas(plan.intersections, pbrSuite);
  const courtyardPathsGrp = buildCourtyardWalkways(plan.courtyardPaths, textures.sidewalkTex);
  group.add(terracePadsGrp, roundaboutsGrp, courtyardPathsGrp);

  // Zebra crosswalks, 3-lens traffic signals, road signs, bus stops, street furniture & evacuation pads
  const crosswalkRes = buildCrosswalkMeshes(plan.crosswalks, textures.crosswalkTex);
  const signalSys = buildTrafficSignalSystem(plan.intersections);
  const roadSignsRes = buildRoadSignSystem(plan.roadSigns, maxAnisotropy);
  disposables.push(...roadSignsRes.textures);
  const amenities = buildBusStopsAndFurniture(
    plan.busStops,
    plan.streetFurniture,
    plan.evacuationShelters,
    pbrSuite
  );
  group.add(crosswalkRes.group, signalSys.group, roadSignsRes.group, amenities.group);

  // 300+ GPU-instanced multi-part realistic buildings + urban trees & parks
  const buildingsRes = populateTownBuildings(
    plan.buildings,
    textures.facadeMap,
    textures.emissiveMap,
    isSoftwareGl,
    pbrSuite
  );
  const parksGroup = buildTownParks(plan.parks, textures.sidewalkTex, pbrSuite);
  const urbanTreesGroup = buildUrbanTreesSystem(plan.urbanTrees, isSoftwareGl, pbrSuite);
  group.add(buildingsRes.group, parksGroup, urbanTreesGroup);

  const resort = buildCoastalResortStructures(
    plan.coastalFacilities,
    textures.woodDeckTex,
    textures.bambooCanopyTex,
    isSoftwareGl,
    pbrSuite
  );
  const wetlandWalkwayGrp = buildWetlandStoneGravelWalkway(
    plan.wetlandWalkway,
    textures.gravelTex,
    textures.concreteTex,
    pbrSuite
  );
  const commTowerSys = buildHilltopCommTower(plan.commTower, isSoftwareGl, pbrSuite);
  const lighthouseSys = buildIslandLighthouse(plan.lighthouse, maxAnisotropy, isSoftwareGl, pbrSuite);
  disposables.push(lighthouseSys.stripeTex);
  group.add(resort.group, wetlandWalkwayGrp, commTowerSys.group, lighthouseSys.group);

  // Street lamps with inward road-facing cantilever arms, luminaire hoods & asphalt light pools
  let lampHeadMat: THREE.MeshBasicMaterial | null = null;
  let lampPoolMat: THREE.MeshBasicMaterial | null = null;
  let lampHaloMat: THREE.MeshBasicMaterial | null = null;
  if (plan.streetLamps.length > 0) {
    const lampCount = plan.streetLamps.length;
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.19, 7.2, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.72 });
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);

    const baseGeo = new THREE.CylinderGeometry(0.24, 0.30, 0.34, 8);
    const baseInst = new THREE.InstancedMesh(baseGeo, poleMat, lampCount);

    // Tapered cantilever outreach arm extending along local +X toward road centerline
    const armGeo = new THREE.BoxGeometry(1.75, 0.11, 0.13);
    const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampCount);

    // Dark anodized luminaire housing perched atop arm tip
    const hoodGeo = new THREE.BoxGeometry(0.72, 0.13, 0.34);
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.78 });
    const hoodInst = new THREE.InstancedMesh(hoodGeo, hoodMat, lampCount);

    // Warm downward-facing LED lens under luminaire hood
    const headGeo = new THREE.BoxGeometry(0.56, 0.08, 0.24);
    lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xd9d1b8 });
    const headInst = new THREE.InstancedMesh(headGeo, lampHeadMat, lampCount);

    const poolGeo = new THREE.PlaneGeometry(18, 18);
    poolGeo.rotateX(-Math.PI * 0.5);
    lampPoolMat = new THREE.MeshBasicMaterial({
      map: textures.lampPoolTex,
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const poolInst = new THREE.InstancedMesh(poolGeo, lampPoolMat, lampCount);
    poolInst.renderOrder = 3;

    const haloGeo = new THREE.SphereGeometry(1.45, 8, 6);
    lampHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffe096,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloInst = new THREE.InstancedMesh(haloGeo, lampHaloMat, lampCount);

    plan.streetLamps.forEach((lamp, i) => {
      _euler.set(0, lamp.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      _pos.set(lamp.x, lamp.y + 3.6, lamp.z);
      _mat4.compose(_pos, _quat, _scale);
      poleInst.setMatrixAt(i, _mat4);

      _pos.set(lamp.x, lamp.y + 0.17, lamp.z);
      _mat4.compose(_pos, _quat, _scale);
      baseInst.setMatrixAt(i, _mat4);

      // Rotate local +X arm inward toward road centerline (Three.js: cos(yaw), 0, -sin(yaw))
      _partEuler.set(0, lamp.yawRad, 0.13);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0.84, 7.06, 0).applyQuaternion(_quat);
      _pos.set(lamp.x + _partOffset.x, lamp.y + _partOffset.y, lamp.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      armInst.setMatrixAt(i, _mat4);

      _partOffset.set(1.66, 7.20, 0).applyQuaternion(_quat);
      _pos.set(lamp.x + _partOffset.x, lamp.y + _partOffset.y, lamp.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      hoodInst.setMatrixAt(i, _mat4);

      _partOffset.set(1.66, 7.11, 0).applyQuaternion(_quat);
      _pos.set(lamp.x + _partOffset.x, lamp.y + _partOffset.y, lamp.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      headInst.setMatrixAt(i, _mat4);

      _partOffset.set(1.66, 7.02, 0).applyQuaternion(_quat);
      _pos.set(lamp.x + _partOffset.x, lamp.y + _partOffset.y, lamp.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      haloInst.setMatrixAt(i, _mat4);

      // Ground light pool projected inward onto the road carriageway
      const dirX = Math.cos(lamp.yawRad);
      const dirZ = -Math.sin(lamp.yawRad);
      _pos.set(lamp.x + dirX * 2.5, lamp.y + 0.10, lamp.z + dirZ * 2.5);
      _mat4.compose(_pos, _quat, _scale);
      poolInst.setMatrixAt(i, _mat4);
    });
    for (const inst of [poleInst, baseInst, armInst, hoodInst, headInst, haloInst, poolInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
    }
    group.add(poleInst, baseInst, armInst, hoodInst, headInst, haloInst, poolInst);
  }

  // GPU-instanced Pedestrians (240 capacity for 220+ live sidewalk/crosswalk/boardwalk agents)
  const pedTorsoGeo = new THREE.BoxGeometry(0.62, 0.95, 0.42);
  const pedHeadGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const pedLimbGeo = new THREE.BoxGeometry(0.22, 0.88, 0.22);
  pedLimbGeo.translate(0, -0.44, 0);

  const pedShirtMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
  const pedSkinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.65 });
  const pedShortsMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.03 });

  const beachTowelGeo = new THREE.BoxGeometry(2.5, 0.06, 1.35);
  const beachTowelMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.0 });
  const beachTowelInst = new THREE.InstancedMesh(beachTowelGeo, beachTowelMat, 96);
  beachTowelInst.frustumCulled = false;
  beachTowelInst.count = 0;
  group.add(beachTowelInst);
  const TOWEL_PALETTE = ['#F97316', '#06B6D4', '#FACC15', '#EC4899', '#10B981', '#F43F5E', '#38BDF8'];

  const pedTorsoInst = new THREE.InstancedMesh(pedTorsoGeo, pedShirtMat, MAX_PEDESTRIANS);
  const pedHeadInst = new THREE.InstancedMesh(pedHeadGeo, pedSkinMat, MAX_PEDESTRIANS);
  const pedArmLInst = new THREE.InstancedMesh(pedLimbGeo, pedShirtMat, MAX_PEDESTRIANS);
  const pedArmRInst = new THREE.InstancedMesh(pedLimbGeo, pedShirtMat, MAX_PEDESTRIANS);
  const pedLegLInst = new THREE.InstancedMesh(pedLimbGeo, pedShortsMat, MAX_PEDESTRIANS);
  const pedLegRInst = new THREE.InstancedMesh(pedLimbGeo, pedShortsMat, MAX_PEDESTRIANS);

  [pedTorsoInst, pedHeadInst, pedArmLInst, pedArmRInst, pedLegLInst, pedLegRInst].forEach((m) => {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  });

  // GPU-instanced Multi-Part 3D Vehicles (sculpted beveled bodies, tinted glass, bumpers, grilles, mirrors, 2-piece spinning wheels, roof gear)
  type VehicleClassSpec = {
    bodyGeo: THREE.BufferGeometry;
    glassGeo: THREE.BufferGeometry;
    len: number;
    wid: number;
    wheelR: number;
    tireW: number;
    axleFront: number;
    axleRear: number;
    trackHalf: number;
    bumperY: number;
    bumperH: number;
    grilleY: number;
    grilleW: number;
    grilleH: number;
    headY: number;
    tailY: number;
    lightZ: number;
    mirrorX: number;
    mirrorY: number;
    mirrorZ: number;
  };

  const makeCenteredExtrude = (
    pts: Array<[number, number]>,
    depth: number,
    bevelThickness: number,
    bevelSize: number
  ): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i][0], pts[i][1]);
    }
    shape.closePath();
    const raw = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelSegments: 2,
      curveSegments: 4,
    });
    raw.translate(0, 0, -depth * 0.5);
    const nonIdx = raw.index ? raw.toNonIndexed() : raw;
    if (nonIdx !== raw) raw.dispose();
    return nonIdx;
  };

  const mergePartsSafe = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return new THREE.BoxGeometry(1, 1, 1);
    return merged;
  };

  const buildSedanClassSpec = (): VehicleClassSpec => {
    const lower = makeCenteredExtrude(
      [
        [-2.28, 0.28],
        [2.28, 0.28],
        [2.32, 0.62],
        [2.12, 0.78],
        [0.74, 0.94],
        [-1.52, 0.94],
        [-2.26, 0.86],
        [-2.32, 0.66],
      ],
      1.88,
      0.06,
      0.05
    );
    const roofFrame = makeCenteredExtrude(
      [
        [0.62, 0.92],
        [0.74, 0.92],
        [0.22, 1.44],
        [-0.94, 1.44],
        [-1.56, 0.92],
        [-1.42, 0.92],
        [-0.88, 1.35],
        [0.18, 1.35],
      ],
      1.54,
      0.04,
      0.03
    );
    const glass = makeCenteredExtrude(
      [
        [0.68, 0.91],
        [0.19, 1.39],
        [-0.90, 1.39],
        [-1.48, 0.91],
      ],
      1.48,
      0.03,
      0.02
    );
    return {
      bodyGeo: mergePartsSafe([lower, roofFrame]),
      glassGeo: glass,
      len: 4.78,
      wid: 2.02,
      wheelR: 0.36,
      tireW: 0.24,
      axleFront: 1.46,
      axleRear: -1.42,
      trackHalf: 0.88,
      bumperY: 0.36,
      bumperH: 0.20,
      grilleY: 0.56,
      grilleW: 0.84,
      grilleH: 0.22,
      headY: 0.66,
      tailY: 0.74,
      lightZ: 0.68,
      mirrorX: 0.66,
      mirrorY: 0.98,
      mirrorZ: 1.04,
    };
  };

  const buildSuvClassSpec = (): VehicleClassSpec => {
    const lower = makeCenteredExtrude(
      [
        [-2.42, 0.36],
        [2.42, 0.36],
        [2.48, 0.78],
        [2.34, 1.08],
        [0.86, 1.16],
        [-2.38, 1.16],
        [-2.48, 0.86],
      ],
      2.02,
      0.06,
      0.06
    );
    const roofFrame = makeCenteredExtrude(
      [
        [0.74, 1.14],
        [0.88, 1.14],
        [0.34, 1.80],
        [-1.96, 1.80],
        [-2.34, 1.14],
        [-2.20, 1.14],
        [-1.88, 1.70],
        [0.28, 1.70],
      ],
      1.72,
      0.05,
      0.04
    );
    const glass = makeCenteredExtrude(
      [
        [0.80, 1.13],
        [0.30, 1.74],
        [-1.90, 1.74],
        [-2.24, 1.13],
      ],
      1.66,
      0.03,
      0.02
    );
    return {
      bodyGeo: mergePartsSafe([lower, roofFrame]),
      glassGeo: glass,
      len: 5.10,
      wid: 2.16,
      wheelR: 0.43,
      tireW: 0.28,
      axleFront: 1.56,
      axleRear: -1.50,
      trackHalf: 0.94,
      bumperY: 0.46,
      bumperH: 0.24,
      grilleY: 0.78,
      grilleW: 0.96,
      grilleH: 0.32,
      headY: 0.86,
      tailY: 0.94,
      lightZ: 0.74,
      mirrorX: 0.82,
      mirrorY: 1.24,
      mirrorZ: 1.12,
    };
  };

  const buildVanClassSpec = (): VehicleClassSpec => {
    const lower = makeCenteredExtrude(
      [
        [-3.04, 0.34],
        [3.04, 0.34],
        [3.10, 0.82],
        [2.94, 1.16],
        [2.04, 1.30],
        [-3.04, 1.30],
        [-3.10, 0.92],
      ],
      2.14,
      0.06,
      0.06
    );
    const roofCap = makeCenteredExtrude(
      [
        [1.92, 1.28],
        [2.06, 1.28],
        [1.36, 2.34],
        [-2.94, 2.34],
        [-3.06, 1.28],
        [-2.62, 1.28],
        [-2.58, 2.22],
        [1.30, 2.22],
      ],
      1.98,
      0.05,
      0.04
    );
    const glass = makeCenteredExtrude(
      [
        [1.98, 1.27],
        [1.32, 2.26],
        [-2.66, 2.26],
        [-2.74, 1.27],
      ],
      1.92,
      0.03,
      0.02
    );
    return {
      bodyGeo: mergePartsSafe([lower, roofCap]),
      glassGeo: glass,
      len: 6.32,
      wid: 2.30,
      wheelR: 0.42,
      tireW: 0.28,
      axleFront: 2.00,
      axleRear: -1.94,
      trackHalf: 1.00,
      bumperY: 0.44,
      bumperH: 0.24,
      grilleY: 0.74,
      grilleW: 1.02,
      grilleH: 0.28,
      headY: 0.82,
      tailY: 0.92,
      lightZ: 0.80,
      mirrorX: 1.72,
      mirrorY: 1.44,
      mirrorZ: 1.19,
    };
  };

  const buildBusClassSpec = (): VehicleClassSpec => {
    const lower = makeCenteredExtrude(
      [
        [-5.12, 0.38],
        [5.12, 0.38],
        [5.16, 1.36],
        [-5.14, 1.36],
      ],
      2.52,
      0.06,
      0.06
    );
    const roofAndRear = makeCenteredExtrude(
      [
        [4.88, 2.60],
        [5.12, 2.60],
        [4.96, 3.04],
        [-5.08, 3.04],
        [-5.14, 1.34],
        [-4.56, 1.34],
        [-4.52, 2.58],
      ],
      2.46,
      0.05,
      0.05
    );
    const glass = makeCenteredExtrude(
      [
        [5.08, 1.34],
        [5.02, 2.62],
        [-4.56, 2.62],
        [-4.62, 1.34],
      ],
      2.38,
      0.04,
      0.02
    );
    return {
      bodyGeo: mergePartsSafe([lower, roofAndRear]),
      glassGeo: glass,
      len: 10.45,
      wid: 2.66,
      wheelR: 0.52,
      tireW: 0.34,
      axleFront: 3.18,
      axleRear: -3.12,
      trackHalf: 1.16,
      bumperY: 0.48,
      bumperH: 0.26,
      grilleY: 0.78,
      grilleW: 1.18,
      grilleH: 0.28,
      headY: 0.84,
      tailY: 1.00,
      lightZ: 0.96,
      mirrorX: 4.94,
      mirrorY: 1.92,
      mirrorZ: 1.38,
    };
  };

  const vehClassSpecs = {
    sedan: buildSedanClassSpec(),
    suv: buildSuvClassSpec(),
    shuttle_van: buildVanClassSpec(),
    bus: buildBusClassSpec(),
  };

  const buildTireGeo = (): THREE.BufferGeometry => {
    const tire = new THREE.CylinderGeometry(1, 1, 1, 18);
    tire.rotateX(Math.PI * 0.5);
    return tire;
  };
  const buildAlloyRimGeo = (): THREE.BufferGeometry => {
    const hub = new THREE.CylinderGeometry(0.62, 0.62, 1.04, 12);
    hub.rotateX(Math.PI * 0.5);
    const hubNonIdx = hub.index ? hub.toNonIndexed() : hub;
    if (hubNonIdx !== hub) hub.dispose();

    const spokeA = new THREE.BoxGeometry(1.16, 0.14, 1.08);
    const spokeANonIdx = spokeA.index ? spokeA.toNonIndexed() : spokeA;
    if (spokeANonIdx !== spokeA) spokeA.dispose();

    const spokeB = new THREE.BoxGeometry(0.14, 1.16, 1.08);
    const spokeBNonIdx = spokeB.index ? spokeB.toNonIndexed() : spokeB;
    if (spokeBNonIdx !== spokeB) spokeB.dispose();

    return mergePartsSafe([hubNonIdx, spokeANonIdx, spokeBNonIdx]);
  };

  const vehTireGeo = buildTireGeo();
  const vehRimGeo = buildAlloyRimGeo();
  const vehBumperGeo = new THREE.BoxGeometry(0.18, 1, 1);
  const vehGrilleGeo = new THREE.BoxGeometry(0.08, 1, 1);
  const vehMirrorGeo = new THREE.BoxGeometry(0.24, 0.15, 0.22);
  const vehLightGeo = new THREE.BoxGeometry(0.12, 0.20, 0.38);
  const vehBusAcGeo = new THREE.BoxGeometry(2.15, 0.32, 1.38);
  const vehSuvRailGeo = new THREE.BoxGeometry(2.05, 0.08, 0.08);
  const vehPatrolBaseGeo = new THREE.BoxGeometry(0.38, 0.08, 1.24);
  const vehPatrolLensGeo = new THREE.BoxGeometry(0.34, 0.14, 0.54);
  const vehBeamGeo = new THREE.PlaneGeometry(16, 5.4);
  vehBeamGeo.rotateX(-Math.PI * 0.5);
  vehBeamGeo.translate(8.0, 0, 0);

  const vehPaintMat = new THREE.MeshPhysicalMaterial({
    roughness: 0.26,
    metalness: 0.52,
    clearcoat: isSoftwareGl ? 0 : 0.85,
    clearcoatRoughness: 0.14,
  });
  const vehGlassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.06,
    metalness: 0.88,
  });
  const vehTireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.88, metalness: 0.08 });
  const vehRimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.24, metalness: 0.85 });
  const vehBumperMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72, metalness: 0.18 });
  const vehGrilleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.82 });
  const vehAcMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.18 });
  const vehHeadMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const vehTailMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const vehPatrolLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const vehBeamMat = new THREE.MeshBasicMaterial({
    map: textures.headlightBeamTex,
    color: 0xfff0c2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  disposables.push(
    vehClassSpecs.sedan.bodyGeo,
    vehClassSpecs.sedan.glassGeo,
    vehClassSpecs.suv.bodyGeo,
    vehClassSpecs.suv.glassGeo,
    vehClassSpecs.shuttle_van.bodyGeo,
    vehClassSpecs.shuttle_van.glassGeo,
    vehClassSpecs.bus.bodyGeo,
    vehClassSpecs.bus.glassGeo,
    vehTireGeo,
    vehRimGeo,
    vehBumperGeo,
    vehGrilleGeo,
    vehMirrorGeo,
    vehLightGeo,
    vehBusAcGeo,
    vehSuvRailGeo,
    vehPatrolBaseGeo,
    vehPatrolLensGeo,
    vehBeamGeo,
    vehPaintMat,
    vehGlassMat,
    vehTireMat,
    vehRimMat,
    vehBumperMat,
    vehGrilleMat,
    vehAcMat,
    vehHeadMat,
    vehTailMat,
    vehPatrolLensMat,
    vehBeamMat
  );

  const vehSedanBodyInst = new THREE.InstancedMesh(vehClassSpecs.sedan.bodyGeo, vehPaintMat, MAX_VEHICLES);
  const vehSedanGlassInst = new THREE.InstancedMesh(vehClassSpecs.sedan.glassGeo, vehGlassMat, MAX_VEHICLES);
  const vehSuvBodyInst = new THREE.InstancedMesh(vehClassSpecs.suv.bodyGeo, vehPaintMat, MAX_VEHICLES);
  const vehSuvGlassInst = new THREE.InstancedMesh(vehClassSpecs.suv.glassGeo, vehGlassMat, MAX_VEHICLES);
  const vehVanBodyInst = new THREE.InstancedMesh(vehClassSpecs.shuttle_van.bodyGeo, vehPaintMat, MAX_VEHICLES);
  const vehVanGlassInst = new THREE.InstancedMesh(vehClassSpecs.shuttle_van.glassGeo, vehGlassMat, MAX_VEHICLES);
  const vehBusBodyInst = new THREE.InstancedMesh(vehClassSpecs.bus.bodyGeo, vehPaintMat, MAX_VEHICLES);
  const vehBusGlassInst = new THREE.InstancedMesh(vehClassSpecs.bus.glassGeo, vehGlassMat, MAX_VEHICLES);

  const vehTireInst = new THREE.InstancedMesh(vehTireGeo, vehTireMat, MAX_VEHICLES * 4);
  const vehRimInst = new THREE.InstancedMesh(vehRimGeo, vehRimMat, MAX_VEHICLES * 4);
  const vehBumperInst = new THREE.InstancedMesh(vehBumperGeo, vehBumperMat, MAX_VEHICLES * 2);
  const vehGrilleInst = new THREE.InstancedMesh(vehGrilleGeo, vehGrilleMat, MAX_VEHICLES);
  const vehMirrorInst = new THREE.InstancedMesh(vehMirrorGeo, vehBumperMat, MAX_VEHICLES * 2);
  const vehHeadInst = new THREE.InstancedMesh(vehLightGeo, vehHeadMat, MAX_VEHICLES * 2);
  const vehTailInst = new THREE.InstancedMesh(vehLightGeo, vehTailMat, MAX_VEHICLES * 2);
  const vehBusAcInst = new THREE.InstancedMesh(vehBusAcGeo, vehAcMat, MAX_VEHICLES * 2);
  const vehSuvRailInst = new THREE.InstancedMesh(vehSuvRailGeo, vehGrilleMat, MAX_VEHICLES * 2);
  const vehPatrolBaseInst = new THREE.InstancedMesh(vehPatrolBaseGeo, vehBumperMat, MAX_VEHICLES);
  const vehPatrolBarLInst = new THREE.InstancedMesh(vehPatrolLensGeo, vehPatrolLensMat, MAX_VEHICLES);
  const vehPatrolBarRInst = new THREE.InstancedMesh(vehPatrolLensGeo, vehPatrolLensMat, MAX_VEHICLES);
  const vehBeamInst = new THREE.InstancedMesh(vehBeamGeo, vehBeamMat, MAX_VEHICLES);
  vehBeamInst.renderOrder = 3;

  const allVehicleInsts = [
    vehSedanBodyInst,
    vehSedanGlassInst,
    vehSuvBodyInst,
    vehSuvGlassInst,
    vehVanBodyInst,
    vehVanGlassInst,
    vehBusBodyInst,
    vehBusGlassInst,
    vehTireInst,
    vehRimInst,
    vehBumperInst,
    vehGrilleInst,
    vehMirrorInst,
    vehHeadInst,
    vehTailInst,
    vehBusAcInst,
    vehSuvRailInst,
    vehPatrolBaseInst,
    vehPatrolBarLInst,
    vehPatrolBarRInst,
    vehBeamInst,
  ];
  allVehicleInsts.forEach((m) => {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  });

  const getVehicleClassSpec = (kind: VehicleKind): VehicleClassSpec => {
    if (kind === 'suv') return vehClassSpecs.suv;
    if (kind === 'shuttle_van') return vehClassSpecs.shuttle_van;
    if (kind === 'bus') return vehClassSpecs.bus;
    return vehClassSpecs.sedan;
  };

  // 3D Emergency Roadblock Barricades + Safety Cones + Flashing Amber Beacons + Selection Pulse Ring
  const barricadeStripeTex = makeCanvasTexture(128, 64, maxAnisotropy, 4, 1, (ctx, w, h) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#dc2626';
    for (let sx = -h; sx < w + h; sx += 32) {
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx + 16, 0);
      ctx.lineTo(sx + 16 - h, h);
      ctx.lineTo(sx - h, h);
      ctx.closePath();
      ctx.fill();
    }
  });
  const barricadeBeamGeo = new THREE.BoxGeometry(0.9, 1.05, 1);
  barricadeBeamGeo.translate(0, 0.54, 0);
  const barricadeConeGeo = new THREE.CylinderGeometry(0.11, 0.34, 0.86, 10);
  barricadeConeGeo.translate(0, 0.43, 0);
  const barricadeBeaconGeo = new THREE.SphereGeometry(0.26, 8, 6);

  const barricadeBeamMat = new THREE.MeshStandardMaterial({
    map: barricadeStripeTex,
    roughness: 0.52,
    metalness: 0.14,
  });
  const barricadeConeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.55,
    metalness: 0.08,
  });
  const barricadeBeaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const barricadeBeamInst = new THREE.InstancedMesh(barricadeBeamGeo, barricadeBeamMat, MAX_ROADBLOCKS);
  const barricadeConeInst = new THREE.InstancedMesh(barricadeConeGeo, barricadeConeMat, MAX_ROADBLOCKS * 4);
  const barricadeBeaconInst = new THREE.InstancedMesh(barricadeBeaconGeo, barricadeBeaconMat, MAX_ROADBLOCKS * 2);
  [barricadeBeamInst, barricadeConeInst, barricadeBeaconInst].forEach((m) => {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  });

  const roadSelectRingGeo = new THREE.RingGeometry(5.8, 7.5, 36);
  roadSelectRingGeo.rotateX(-Math.PI * 0.5);
  const roadSelectRingMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const roadSelectRing = new THREE.Mesh(roadSelectRingGeo, roadSelectRingMat);
  roadSelectRing.visible = false;
  roadSelectRing.renderOrder = 4;
  group.add(roadSelectRing);

  disposables.push(
    barricadeStripeTex,
    barricadeBeamGeo,
    barricadeConeGeo,
    barricadeBeaconGeo,
    barricadeBeamMat,
    barricadeConeMat,
    barricadeBeaconMat,
    roadSelectRingGeo,
    roadSelectRingMat
  );

  function update(
    worldLife: WorldLifeState,
    elapsed: number,
    nightLightFactor = 0,
    wetness = 0,
    lightningFlash = 0,
    roadblocks: RoadblockSpec[] = [],
    selectedRoad: RoadSelectionHighlight | null = null
  ) {
    // 0. Dynamic Day/Night & Wet Storm Surface Response (zero GC)
    const nf = Math.max(0, Math.min(1, nightLightFactor));
    const wet = Math.max(0, Math.min(1, wetness));
    const flash = Math.max(0, Math.min(1, lightningFlash));

    // Wet asphalt, concrete sidewalks, and crosswalks turn glossy & reflective under rain
    roadMat.roughness = 0.86 - wet * 0.70;
    roadMat.metalness = 0.06 + wet * 0.34 + flash * 0.08;
    roadMat.bumpScale = 0.08 - wet * 0.04;
    sidewalkCurbMat.roughness = 0.9 - wet * 0.56;
    sidewalkCurbMat.metalness = 0.02 + wet * 0.18;
    if (crosswalkRes.material) {
      crosswalkRes.material.roughness = 0.78 - wet * 0.58;
      crosswalkRes.material.metalness = 0.04 + wet * 0.24;
    }

    // Building windows illuminate warmly across twilight, night, and heavy daytime storms
    const winEmissive = nf * 1.45;
    for (let f = 0; f < buildingsRes.facadeMaterials.length; f++) {
      buildingsRes.facadeMaterials[f].emissiveIntensity = winEmissive;
    }
    resort.hotelWindowMat.emissiveIntensity = winEmissive;
    lighthouseSys.keeperWinMat.emissiveIntensity = winEmissive;

    // Hilltop comm tower pulsing red aviation obstruction beacon
    const towerPulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 3.4));
    commTowerSys.beaconMat.color.setRGB(towerPulse, 0.08 * towerPulse, 0.08 * towerPulse);
    commTowerSys.beaconHaloMat.opacity = (0.28 + nf * 0.45) * towerPulse;

    // Northern island lighthouse 360-degree rotating twin light beams
    lighthouseSys.beamPivot.rotation.y = elapsed * 0.72;
    lighthouseSys.beamMat.opacity = 0.14 + nf * 0.34;
    lighthouseSys.fresnelMat.emissiveIntensity = 1.1 + nf * 1.4;

    // Street-lamp heads, additive ground pools & halos
    if (lampHeadMat && lampPoolMat && lampHaloMat) {
      lampHeadMat.color.setRGB(
        0.72 + nf * 0.28,
        0.70 + nf * 0.22,
        0.64 + nf * 0.05
      );
      lampPoolMat.opacity = nf * (0.34 + wet * 0.18);
      lampHaloMat.opacity = nf * 0.24;
    }

    // Vehicle headlight intensity & projected beam cones
    vehHeadMat.color.setRGB(0.88 + nf * 0.12, 0.86 + nf * 0.12, 0.72 + nf * 0.18);
    vehBeamMat.opacity = nf * (0.36 + wet * 0.16);
    vehBeamInst.visible = nf > 0.04;

    // 1. Live traffic signals update
    signalSys.updateSignals(worldLife.trafficSignals ?? [], elapsed);

    // 2. Pulse evacuation shelter beacon rings when flood/evac active
    if (amenities.shelterRingMat) {
      amenities.shelterRingMat.opacity = worldLife.evacuationActive
        ? 0.48 + Math.sin(elapsed * 4.5) * 0.35
        : 0.22;
    }

    // 3. Moored boats & sailboats gentle heave
    for (let bi = 0; bi < resort.mooredBoats.length; bi++) {
      const boat = resort.mooredBoats[bi];
      boat.position.y = 0.22 + Math.sin(elapsed * 2.1 + bi * 1.4) * 0.18;
      boat.rotation.z = Math.sin(elapsed * 1.6 + bi) * 0.045;
    }

    // 4. Update 220+ instanced pedestrians with distinct articulated poses (walk/run, swim, sunbathe, shade seat, tea sip, forest hike, indoors)
    const pedCount = Math.min(MAX_PEDESTRIANS, worldLife.pedestrians.length);
    pedTorsoInst.count = pedCount;
    pedHeadInst.count = pedCount;
    pedArmLInst.count = pedCount;
    pedArmRInst.count = pedCount;
    pedLegLInst.count = pedCount;
    pedLegRInst.count = pedCount;
    let towelCount = 0;

    for (let i = 0; i < pedCount; i++) {
      const npc = worldLife.pedestrians[i];
      const behav = npc.behavior;

      if (behav === 'inside_building') {
        _scale.set(0, 0, 0);
        _pos.set(npc.x, npc.y, npc.z);
        _quat.identity();
        _mat4.compose(_pos, _quat, _scale);
        pedTorsoInst.setMatrixAt(i, _mat4);
        pedHeadInst.setMatrixAt(i, _mat4);
        pedArmLInst.setMatrixAt(i, _mat4);
        pedArmRInst.setMatrixAt(i, _mat4);
        pedLegLInst.setMatrixAt(i, _mat4);
        pedLegRInst.setMatrixAt(i, _mat4);
        continue;
      }

      if (behav === 'sunbathing') {
        // Place colorful beach towel flat under sunbather
        if (towelCount < 96) {
          _partEuler.set(0, -npc.headingRad, 0);
          _partQuat.setFromEuler(_partEuler);
          _pos.set(npc.x, npc.y + 0.05, npc.z);
          _scale.set(1.25, 1.0, 1.25);
          _mat4.compose(_pos, _partQuat, _scale);
          beachTowelInst.setMatrixAt(towelCount, _mat4);
          beachTowelInst.setColorAt(towelCount, _color.set(TOWEL_PALETTE[i % TOWEL_PALETTE.length]));
          towelCount++;
        }
        const breath = Math.sin(elapsed * 1.9 + i * 0.8) * 0.02;
        _euler.set(0, -npc.headingRad, -Math.PI * 0.5);
        _quat.setFromEuler(_euler);
        _scale.set(1.32, 1.32, 1.32);
        const baseY = npc.y + 0.34 + breath;

        _partOffset.set(0, 0, 0);
        _pos.set(npc.x, baseY, npc.z);
        _mat4.compose(_pos, _quat, _scale);
        pedTorsoInst.setMatrixAt(i, _mat4);
        pedTorsoInst.setColorAt(i, _color.set(npc.shirtHex));

        _partOffset.set(0, 0.86, 0).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y + 0.06, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedHeadInst.setMatrixAt(i, _mat4);

        _partOffset.set(0, 0.35, -0.5).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedArmLInst.setMatrixAt(i, _mat4);
        pedArmLInst.setColorAt(i, _color.set(npc.shirtHex));

        _partOffset.set(0, 0.35, 0.5).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedArmRInst.setMatrixAt(i, _mat4);
        pedArmRInst.setColorAt(i, _color.set(npc.shirtHex));

        _partOffset.set(0, -0.55, -0.2).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedLegLInst.setMatrixAt(i, _mat4);
        pedLegLInst.setColorAt(i, _color.set(npc.shortsHex));

        _partOffset.set(0, -0.55, 0.2).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedLegRInst.setMatrixAt(i, _mat4);
        pedLegRInst.setColorAt(i, _color.set(npc.shortsHex));
        continue;
      }

      if (behav === 'swimming') {
        // Horizontal freestyle stroke + flutter kick at water surface
        const stroke = elapsed * 5.0 + i * 1.3;
        const bob = Math.sin(elapsed * 2.8 + i) * 0.14;
        _euler.set(Math.sin(stroke) * 0.12, -npc.headingRad, -Math.PI * 0.44);
        _quat.setFromEuler(_euler);
        _scale.set(1.32, 1.32, 1.32);
        const baseY = npc.y + 0.22 + bob;

        _pos.set(npc.x, baseY, npc.z);
        _mat4.compose(_pos, _quat, _scale);
        pedTorsoInst.setMatrixAt(i, _mat4);
        pedTorsoInst.setColorAt(i, _color.set(npc.shirtHex));

        _partOffset.set(0, 0.85, 0).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y + 0.14, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedHeadInst.setMatrixAt(i, _mat4);

        _partEuler.set(0, -npc.headingRad, -Math.PI * 0.44 + Math.sin(stroke) * 1.1);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, 0.42, -0.45).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedArmLInst.setMatrixAt(i, _mat4);
        pedArmLInst.setColorAt(i, _color.set(npc.shirtHex));

        _partEuler.set(0, -npc.headingRad, -Math.PI * 0.44 - Math.sin(stroke) * 1.1);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, 0.42, 0.45).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedArmRInst.setMatrixAt(i, _mat4);
        pedArmRInst.setColorAt(i, _color.set(npc.shirtHex));

        const kick = Math.sin(stroke * 2.2) * 0.35;
        _partEuler.set(0, -npc.headingRad, -Math.PI * 0.44 + kick);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, -0.58, -0.18).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedLegLInst.setMatrixAt(i, _mat4);
        pedLegLInst.setColorAt(i, _color.set(npc.shortsHex));

        _partEuler.set(0, -npc.headingRad, -Math.PI * 0.44 - kick);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, -0.58, 0.18).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedLegRInst.setMatrixAt(i, _mat4);
        pedLegRInst.setColorAt(i, _color.set(npc.shortsHex));
        continue;
      }

      if (behav === 'resting_shade' || behav === 'dining_tea') {
        // Seated pose under shade umbrellas or choyxona/cafe terraces with subtle tea-sipping arm motion
        const isTea = behav === 'dining_tea';
        const sipWave = isTea ? Math.max(0, Math.sin(elapsed * 1.4 + i * 2.1)) * 0.72 : 0;
        const headLook = Math.sin(elapsed * 0.9 + i * 1.7) * 0.25;
        _euler.set(0, -npc.headingRad, isTea ? -0.06 : 0.08);
        _quat.setFromEuler(_euler);
        _scale.set(1.35, 1.35, 1.35);
        const baseY = npc.y - 0.56;

        _partOffset.set(0, 1.5, 0).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        pedTorsoInst.setMatrixAt(i, _mat4);
        pedTorsoInst.setColorAt(i, _color.set(npc.shirtHex));

        _partEuler.set(0, -npc.headingRad + headLook, 0);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, 2.32, 0).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedHeadInst.setMatrixAt(i, _mat4);

        _partEuler.set(0, -npc.headingRad, 0.35);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, 1.88, -0.44).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedArmLInst.setMatrixAt(i, _mat4);
        pedArmLInst.setColorAt(i, _color.set(npc.shirtHex));

        _partEuler.set(0, -npc.headingRad, 0.45 + sipWave);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0, 1.88, 0.44).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedArmRInst.setMatrixAt(i, _mat4);
        pedArmRInst.setColorAt(i, _color.set(npc.shirtHex));

        // Bent seated legs extending forward
        _partEuler.set(0, -npc.headingRad, Math.PI * 0.44);
        _partQuat.setFromEuler(_partEuler);
        _partOffset.set(0.18, 1.0, -0.18).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedLegLInst.setMatrixAt(i, _mat4);
        pedLegLInst.setColorAt(i, _color.set(npc.shortsHex));

        _partOffset.set(0.18, 1.0, 0.18).applyQuaternion(_quat);
        _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        pedLegRInst.setMatrixAt(i, _mat4);
        pedLegRInst.setColorAt(i, _color.set(npc.shortsHex));
        continue;
      }

      const baseSpd = Math.max(0.5, npc.baseSpeedMps);
      const speedRatio = Math.min(1.6, Math.max(0, npc.speedMps / baseSpd));
      const locoBlend = Math.min(1.0, speedRatio);
      const runBlend = npc.evacuating ? Math.min(1.0, Math.max(0, speedRatio - 0.55) * 1.4) : 0;
      const hikeBoost = behav === 'hiking_forest' ? 1.18 : 1.0;

      // Blended gait frequency & stride amplitude
      const phase = npc.walkPhase;
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const idleBreath = (1 - locoBlend) * Math.sin(elapsed * 2.1 + i * 0.73) * 0.028;
      const idleLookYaw =
        (behav === 'waiting_crosswalk' || behav === 'waiting_bus')
          ? Math.sin(elapsed * 1.15 + i * 1.9) * 0.24
          : 0;

      const strideAmp = locoBlend * (0.42 + runBlend * 0.36) * hikeBoost;
      const armAmp = locoBlend * (0.48 + runBlend * 0.44) * hikeBoost;
      const swing = sinP * strideAmp;
      const armSwing = sinP * armAmp;

      // Pelvis height compensation (keeps stance foot closer to terrain during wide strides)
      const pelvisDrop = locoBlend * (1 - Math.abs(cosP)) * (0.045 + runBlend * 0.035);
      const bounce = locoBlend * Math.abs(sinP) * (0.08 + runBlend * 0.075) - pelvisDrop + idleBreath;
      const lean =
        -runBlend * 0.19 - locoBlend * (behav === 'hiking_forest' ? 0.1 : 0.035) +
        (behav === 'waiting_crosswalk' ? 0.03 : 0);
      const torsoTwist = locoBlend * sinP * (0.085 + runBlend * 0.09);
      const hipRoll = locoBlend * cosP * 0.035;

      _euler.set(hipRoll, -npc.headingRad + torsoTwist, lean);
      _quat.setFromEuler(_euler);
      _scale.set(1.35, 1.35, 1.35);

      const baseY = npc.y + bounce;

      _partOffset.set(0, 1.55, 0).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      pedTorsoInst.setMatrixAt(i, _mat4);
      pedTorsoInst.setColorAt(i, _color.set(npc.shirtHex));

      // Counter-stabilized head gaze with idle crosswalk scan
      _partEuler.set(0, -npc.headingRad + idleLookYaw, lean * 0.35);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 2.38, 0).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedHeadInst.setMatrixAt(i, _mat4);

      _partEuler.set(0, -npc.headingRad + torsoTwist * 0.5, lean + armSwing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.98, -0.45).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedArmLInst.setMatrixAt(i, _mat4);
      pedArmLInst.setColorAt(i, _color.set(npc.shirtHex));

      _partEuler.set(0, -npc.headingRad + torsoTwist * 0.5, lean - armSwing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.98, 0.45).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedArmRInst.setMatrixAt(i, _mat4);
      pedArmRInst.setColorAt(i, _color.set(npc.shirtHex));

      // Subtle knee-lift Y shift for swing leg during stride peak
      const legLLift = locoBlend * Math.max(0, -cosP) * 0.09;
      const legRLift = locoBlend * Math.max(0, cosP) * 0.09;

      _partEuler.set(0, -npc.headingRad, -swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.05 + legLLift, -0.18).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedLegLInst.setMatrixAt(i, _mat4);
      pedLegLInst.setColorAt(i, _color.set(npc.shortsHex));

      _partEuler.set(0, -npc.headingRad, swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.05 + legRLift, 0.18).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedLegRInst.setMatrixAt(i, _mat4);
      pedLegRInst.setColorAt(i, _color.set(npc.shortsHex));
    }

    beachTowelInst.count = towelCount;
    beachTowelInst.instanceMatrix.needsUpdate = true;
    if (beachTowelInst.instanceColor) beachTowelInst.instanceColor.needsUpdate = true;

    [pedTorsoInst, pedHeadInst, pedArmLInst, pedArmRInst, pedLegLInst, pedLegRInst].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });

    // 5. Update 64+ realistic multi-part vehicles on asphalt wearing surface
    const vehCount = Math.min(MAX_VEHICLES, worldLife.vehicles.length);
    const hazardBlinkOn = Math.floor(elapsed * 4.5) % 2 === 0;
    const patrolStrobeA = Math.floor(elapsed * 6.5) % 2 === 0;

    let sedanCount = 0;
    let suvCount = 0;
    let vanCount = 0;
    let busCount = 0;
    let busAcCount = 0;
    let suvRailCount = 0;
    let patrolCount = 0;

    for (let i = 0; i < vehCount; i++) {
      const v = worldLife.vehicles[i];
      const spec = getVehicleClassSpec(v.kind);
      const roadContactY = v.y + 0.03;

      _euler.set(0, -v.headingRad, v.slopePitchRad);
      _quat.setFromEuler(_euler);
      _pos.set(v.x, roadContactY, v.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);

      const paintColorHex = v.kind === 'patrol' ? '#0f172a' : v.bodyHex;
      if (v.kind === 'suv') {
        vehSuvBodyInst.setMatrixAt(suvCount, _mat4);
        vehSuvBodyInst.setColorAt(suvCount, _color.set(paintColorHex));
        vehSuvGlassInst.setMatrixAt(suvCount, _mat4);
        suvCount++;

        for (let rSide = -1; rSide <= 1; rSide += 2) {
          _partOffset.set(-0.45, 1.88, rSide * 0.68).applyQuaternion(_quat);
          _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          vehSuvRailInst.setMatrixAt(suvRailCount++, _mat4);
        }
      } else if (v.kind === 'shuttle_van') {
        vehVanBodyInst.setMatrixAt(vanCount, _mat4);
        vehVanBodyInst.setColorAt(vanCount, _color.set(paintColorHex));
        vehVanGlassInst.setMatrixAt(vanCount, _mat4);
        vanCount++;
      } else if (v.kind === 'bus') {
        vehBusBodyInst.setMatrixAt(busCount, _mat4);
        vehBusBodyInst.setColorAt(busCount, _color.set(paintColorHex));
        vehBusGlassInst.setMatrixAt(busCount, _mat4);
        busCount++;

        for (let acX = -1.7; acX <= 1.7; acX += 3.4) {
          _partOffset.set(acX, 3.22, 0).applyQuaternion(_quat);
          _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          vehBusAcInst.setMatrixAt(busAcCount++, _mat4);
        }
      } else {
        vehSedanBodyInst.setMatrixAt(sedanCount, _mat4);
        vehSedanBodyInst.setColorAt(sedanCount, _color.set(paintColorHex));
        vehSedanGlassInst.setMatrixAt(sedanCount, _mat4);
        sedanCount++;

        if (v.kind === 'patrol') {
          _partOffset.set(-0.24, 1.50, 0).applyQuaternion(_quat);
          _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          vehPatrolBaseInst.setMatrixAt(patrolCount, _mat4);

          _partOffset.set(-0.24, 1.56, -0.32).applyQuaternion(_quat);
          _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          vehPatrolBarLInst.setMatrixAt(patrolCount, _mat4);
          vehPatrolBarLInst.setColorAt(
            patrolCount,
            _color.set(patrolStrobeA ? '#ff2424' : '#450a0a')
          );

          _partOffset.set(-0.24, 1.56, 0.32).applyQuaternion(_quat);
          _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
          _mat4.compose(_pos, _quat, _scale);
          vehPatrolBarRInst.setMatrixAt(patrolCount, _mat4);
          vehPatrolBarRInst.setColorAt(
            patrolCount,
            _color.set(patrolStrobeA ? '#1e3a8a' : '#3b82f6')
          );
          patrolCount++;
        }
      }

      // Front & rear bumpers
      _scale.set(1, spec.bumperH, spec.wid * 0.94);
      _partOffset.set(spec.len * 0.49, spec.bumperY, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      vehBumperInst.setMatrixAt(i * 2, _mat4);

      _partOffset.set(-spec.len * 0.49, spec.bumperY, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      vehBumperInst.setMatrixAt(i * 2 + 1, _mat4);

      // Chrome radiator grille
      _scale.set(1, spec.grilleH, spec.grilleW);
      _partOffset.set(spec.len * 0.495, spec.grilleY, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      vehGrilleInst.setMatrixAt(i, _mat4);

      // Wing side mirrors
      _scale.set(1, 1, 1);
      _partOffset.set(spec.mirrorX, spec.mirrorY, -spec.mirrorZ).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      vehMirrorInst.setMatrixAt(i * 2, _mat4);

      _partOffset.set(spec.mirrorX, spec.mirrorY, spec.mirrorZ).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      vehMirrorInst.setMatrixAt(i * 2 + 1, _mat4);

      // Two-piece spinning wheels (rubber tires + metallic alloy cross-spoke rims)
      _partEuler.set(0, -v.headingRad, v.slopePitchRad - v.wheelPhase);
      _partQuat.setFromEuler(_partEuler);
      _scale.set(spec.wheelR, spec.wheelR, spec.tireW);
      for (let w = 0; w < 4; w++) {
        const ax = w < 2 ? spec.axleFront : spec.axleRear;
        const az = w % 2 === 0 ? -spec.trackHalf : spec.trackHalf;
        _partOffset.set(ax, spec.wheelR, az).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        vehTireInst.setMatrixAt(i * 4 + w, _mat4);
        vehRimInst.setMatrixAt(i * 4 + w, _mat4);
      }

      const tailHex =
        v.hazardLights && hazardBlinkOn
          ? '#f59e0b'
          : v.braking
            ? '#ff1a1a'
            : '#7f1d1d';

      _scale.set(1, 1, 1);
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const zOff = (sideIdx === 0 ? -1 : 1) * spec.lightZ;

        _partOffset.set(spec.len * 0.495, spec.headY, zOff).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        vehHeadInst.setMatrixAt(i * 2 + sideIdx, _mat4);

        _partOffset.set(-spec.len * 0.495, spec.tailY, zOff).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        vehTailInst.setMatrixAt(i * 2 + sideIdx, _mat4);
        vehTailInst.setColorAt(i * 2 + sideIdx, _color.set(tailHex));
      }

      // Projected forward headlight beam cone resting slightly above road asphalt
      _partOffset.set(spec.len * 0.46, 0.16, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, roadContactY + _partOffset.y, v.z + _partOffset.z);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      vehBeamInst.setMatrixAt(i, _mat4);
    }

    vehSedanBodyInst.count = sedanCount;
    vehSedanGlassInst.count = sedanCount;
    vehSuvBodyInst.count = suvCount;
    vehSuvGlassInst.count = suvCount;
    vehVanBodyInst.count = vanCount;
    vehVanGlassInst.count = vanCount;
    vehBusBodyInst.count = busCount;
    vehBusGlassInst.count = busCount;

    vehTireInst.count = vehCount * 4;
    vehRimInst.count = vehCount * 4;
    vehBumperInst.count = vehCount * 2;
    vehGrilleInst.count = vehCount;
    vehMirrorInst.count = vehCount * 2;
    vehHeadInst.count = vehCount * 2;
    vehTailInst.count = vehCount * 2;
    vehBeamInst.count = vehCount;
    vehBusAcInst.count = busAcCount;
    vehSuvRailInst.count = suvRailCount;
    vehPatrolBaseInst.count = patrolCount;
    vehPatrolBarLInst.count = patrolCount;
    vehPatrolBarRInst.count = patrolCount;

    for (let m = 0; m < allVehicleInsts.length; m++) {
      const inst = allVehicleInsts[m];
      if (inst.count > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    }

    // 6. Update 3D Emergency Roadblock Barricades, Cones, Flashing Beacons & Road Selection Ring
    const rbCount = Math.min(MAX_ROADBLOCKS, roadblocks.length);
    barricadeBeamInst.count = rbCount;
    barricadeConeInst.count = rbCount * 4;
    barricadeBeaconInst.count = rbCount * 2;
    const beaconFlashOn = Math.floor(elapsed * 5.2) % 2 === 0;

    for (let r = 0; r < rbCount; r++) {
      const rb = roadblocks[r];
      const baseY = rb.y + 0.03;
      _euler.set(0, -rb.yawRad, 0);
      _quat.setFromEuler(_euler);

      _pos.set(rb.x, baseY, rb.z);
      _scale.set(1, 1, rb.widthM * 0.90);
      _mat4.compose(_pos, _quat, _scale);
      barricadeBeamInst.setMatrixAt(r, _mat4);

      _scale.set(1, 1, 1);
      const coneOffsets = [
        [1.45, -rb.widthM * 0.36],
        [1.45, rb.widthM * 0.36],
        [-1.45, -rb.widthM * 0.36],
        [-1.45, rb.widthM * 0.36],
      ];
      for (let c = 0; c < 4; c++) {
        _partOffset.set(coneOffsets[c][0], 0, coneOffsets[c][1]).applyQuaternion(_quat);
        _pos.set(rb.x + _partOffset.x, baseY + _partOffset.y, rb.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        barricadeConeInst.setMatrixAt(r * 4 + c, _mat4);
      }

      for (let b = 0; b < 2; b++) {
        const zB = (b === 0 ? -1 : 1) * rb.widthM * 0.30;
        _partOffset.set(0, 1.24, zB).applyQuaternion(_quat);
        _pos.set(rb.x + _partOffset.x, baseY + _partOffset.y, rb.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        barricadeBeaconInst.setMatrixAt(r * 2 + b, _mat4);
        const lit = (b === 0) === beaconFlashOn;
        barricadeBeaconInst.setColorAt(r * 2 + b, _color.set(lit ? '#f59e0b' : '#451a03'));
      }
    }
    if (rbCount > 0) {
      barricadeBeamInst.instanceMatrix.needsUpdate = true;
      barricadeConeInst.instanceMatrix.needsUpdate = true;
      barricadeBeaconInst.instanceMatrix.needsUpdate = true;
      if (barricadeBeaconInst.instanceColor) barricadeBeaconInst.instanceColor.needsUpdate = true;
    }

    if (selectedRoad) {
      roadSelectRing.visible = true;
      roadSelectRing.position.set(selectedRoad.x, selectedRoad.y + 0.16, selectedRoad.z);
      const pulse = 1 + Math.sin(elapsed * 4.5) * 0.08;
      roadSelectRing.scale.set(pulse, 1, pulse);
      roadSelectRingMat.color.setHex(selectedRoad.isClosed ? 0xf59e0b : 0x22d3ee);
      roadSelectRingMat.opacity = 0.68 + Math.sin(elapsed * 4.5) * 0.24;
    } else {
      roadSelectRing.visible = false;
    }
  }

  function dispose() {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    for (const d of disposables) {
      d.dispose();
    }
  }

  return {
    group,
    plan,
    pickableRoadMeshes,
    update,
    dispose,
  };
}
