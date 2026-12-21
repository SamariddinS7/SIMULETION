import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BuildingLotSpec,
  CoastalFacilitySpec,
  generateWorldInfrastructure,
  ParkPlazaSpec,
  RoadPolylineSpec,
  WorldInfrastructurePlan,
} from '@/lib/sim/worldInfrastructure';
import { ScenarioDefinition } from '@/lib/sim/types';
import { VehicleKind, WorldLifeState } from '@/lib/sim/worldLife';

export interface UrbanAndCoastSystem {
  group: THREE.Group;
  plan: WorldInfrastructurePlan;
  update: (worldLife: WorldLifeState, elapsed: number) => void;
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

const MAX_PEDESTRIANS = 64;
const MAX_VEHICLES = 28;

function makeCanvasTexture(
  width: number,
  height: number,
  maxAnisotropy: number,
  repeatX: number,
  repeatY: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createProceduralTextures(maxAnisotropy: number) {
  const asphaltTex = makeCanvasTexture(256, 256, maxAnisotropy, 1, 1, (ctx, w, h) => {
    ctx.fillStyle = '#2b3038';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const gx = (Math.sin(i * 19.3) * 0.5 + 0.5) * w;
      const gy = (Math.cos(i * 37.1) * 0.5 + 0.5) * h;
      const v = 36 + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(gx, gy, 2, 2);
    }
    ctx.fillStyle = '#d4dde6';
    ctx.fillRect(10, 0, 5, h);
    ctx.fillRect(w - 15, 0, 5, h);
    ctx.fillStyle = '#eab308';
    for (let y = 8; y < h; y += 44) {
      ctx.fillRect(w * 0.5 - 3, y, 6, 22);
    }
  });

  const sidewalkTex = makeCanvasTexture(128, 128, maxAnisotropy, 4, 4, (ctx, w, h) => {
    ctx.fillStyle = '#b9b3a7';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#928c80';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        const shade = ((x + y) / 32) % 2 === 0 ? '#c3bdb1' : '#afa99d';
        ctx.fillStyle = shade;
        ctx.fillRect(x + 1, y + 1, 30, 30);
        ctx.strokeRect(x, y, 32, 32);
      }
    }
  });

  const facadeTex = makeCanvasTexture(256, 256, maxAnisotropy, 2, 2, (ctx, w, h) => {
    ctx.fillStyle = '#e5dfd5';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cbc3b7';
    for (let y = 0; y < h; y += 64) {
      ctx.fillRect(0, y, w, 6);
    }
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const wx = 12 + col * 62;
        const wy = 14 + row * 64;
        ctx.fillStyle = '#8b8378';
        ctx.fillRect(wx - 2, wy - 2, 42, 40);
        const grad = ctx.createLinearGradient(wx, wy, wx + 38, wy + 36);
        grad.addColorStop(0, '#274056');
        grad.addColorStop(0.55, '#192b3b');
        grad.addColorStop(1, '#395a73');
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, 38, 36);
        ctx.fillStyle = '#9aa5b1';
        ctx.fillRect(wx + 18, wy, 2, 36);
        ctx.fillRect(wx, wy + 18, 38, 2);
      }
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
    ctx.fillStyle = 'rgba(65,42,20,0.35)';
    for (let y = 0; y < h; y += 64) {
      ctx.fillRect(0, y, w, 2);
    }
  });

  const bambooCanopyTex = makeCanvasTexture(128, 128, maxAnisotropy, 3, 2, (ctx, w, h) => {
    ctx.fillStyle = '#d4b483';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      ctx.fillStyle = x % 32 === 0 ? '#c7a470' : '#dec194';
      ctx.fillRect(x, 0, 14, h);
    }
    ctx.fillStyle = 'rgba(120,86,44,0.28)';
    for (let y = 0; y < h; y += 16) {
      ctx.fillRect(0, y, w, 2);
    }
  });

  return {
    asphaltTex,
    sidewalkTex,
    facadeTex,
    woodDeckTex,
    bambooCanopyTex,
  };
}

function buildRoadRibbonGeometry(road: RoadPolylineSpec): THREE.BufferGeometry {
  const pts = road.points;
  const halfW = road.widthM * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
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
    const vCoord = (road.cumulativeLengths[i] ?? 0) / 14;
    const yLift = road.isBridge ? p.y + 0.28 : p.y + 0.22;

    positions.push(
      p.x + nx * halfW,
      yLift,
      p.z + nz * halfW,
      p.x - nx * halfW,
      yLift,
      p.z - nz * halfW
    );
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, vCoord, 1, vCoord);

    if (i < pts.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCurbSkirtGeometry(road: RoadPolylineSpec): THREE.BufferGeometry {
  const pts = road.points;
  const halfW = road.widthM * 0.5 + 0.6;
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
    const topY = road.isBridge ? p.y + 0.2 : p.y + 0.12;
    const botY = road.isBridge ? p.y - 1.2 : p.y - 2.4;
    const v = (road.cumulativeLengths[i] ?? 0) / 10;

    positions.push(
      p.x + nx * (halfW + 0.8),
      botY,
      p.z + nz * (halfW + 0.8),
      p.x + nx * halfW,
      topY,
      p.z + nz * halfW,
      p.x - nx * halfW,
      topY,
      p.z - nz * halfW,
      p.x - nx * (halfW + 0.8),
      botY,
      p.z - nz * (halfW + 0.8)
    );
    uvs.push(0, v, 0.25, v, 0.75, v, 1, v);

    if (i < pts.length - 1) {
      const b = i * 4;
      const n = (i + 1) * 4;
      indices.push(b, b + 1, n, b + 1, n + 1, n);
      indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
      indices.push(b + 2, b + 3, n + 2, b + 3, n + 3, n + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildValleyArchBridgeDetails(
  bridgeRoad: RoadPolylineSpec,
  concreteMat: THREE.Material,
  steelMat: THREE.Material,
  railMat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'ValleyArchBridgeStructure';
  const pts = bridgeRoad.points;
  if (pts.length < 4) return grp;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const midIdx = Math.floor(pts.length * 0.5);
  const midPt = pts[midIdx];
  const bx = midPt.x;
  const deckY = bridgeRoad.bridgeDeckY ?? midPt.y;
  const spanZ = Math.abs(last.z - first.z);
  const halfSpan = spanZ * 0.42;
  const midZ = (first.z + last.z) * 0.5;
  const halfW = bridgeRoad.widthM * 0.5 + 0.55;

  const pierZs = [midZ - halfSpan * 0.65, midZ - halfSpan * 0.28, midZ + halfSpan * 0.28, midZ + halfSpan * 0.65];
  const pierGeo = new THREE.BoxGeometry(8.5, 44, 3.2);
  for (const pz of pierZs) {
    const pier = new THREE.Mesh(pierGeo, concreteMat);
    pier.position.set(bx, deckY - 22.5, pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    grp.add(pier);
  }

  const archParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const sx = bx + side * (halfW + 0.4);
    const segments = 24;
    for (let i = 0; i < segments; i++) {
      const u0 = (i / segments) * 2 - 1;
      const u1 = ((i + 1) / segments) * 2 - 1;
      const z0 = midZ + u0 * halfSpan * 0.66;
      const z1 = midZ + u1 * halfSpan * 0.66;
      const y0 = deckY + 26 * (1 - u0 * u0) - 2;
      const y1 = deckY + 26 * (1 - u1 * u1) - 2;

      const segLen = Math.hypot(z1 - z0, y1 - y0);
      const rib = new THREE.BoxGeometry(1.1, 1.3, segLen + 0.25);
      rib.rotateX(-Math.atan2(y1 - y0, z1 - z0));
      rib.translate(sx, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      archParts.push(rib);

      if (i % 2 === 1 && i < segments - 1) {
        const dropH = Math.max(1.5, y0 - deckY);
        const cable = new THREE.CylinderGeometry(0.16, 0.16, dropH, 6);
        cable.translate(sx, deckY + dropH * 0.5, z0);
        archParts.push(cable);
      }
    }

    const rail = new THREE.BoxGeometry(0.45, 1.15, spanZ * 0.94);
    rail.translate(bx + side * halfW, deckY + 0.85, midZ);
    const railMesh = new THREE.Mesh(rail, railMat);
    grp.add(railMesh);
  }

  for (let i = -3; i <= 3; i++) {
    const u = i / 4.2;
    const zPos = midZ + u * halfSpan * 0.66;
    const yPos = deckY + 26 * (1 - u * u) - 2;
    if (yPos > deckY + 7) {
      const brace = new THREE.BoxGeometry(halfW * 2 + 1.2, 0.75, 0.75);
      brace.translate(bx, yPos, zPos);
      archParts.push(brace);
    }
  }

  const mergedArch = mergeGeometries(archParts, false);
  archParts.forEach((g) => g.dispose());
  if (mergedArch) {
    const archMesh = new THREE.Mesh(mergedArch, steelMat);
    archMesh.castShadow = true;
    grp.add(archMesh);
  }

  return grp;
}

function populateTownBuildings(
  buildings: BuildingLotSpec[],
  facadeTex: THREE.Texture,
  isSoftwareGl: boolean
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'FoothillTownBuildings';
  const count = buildings.length;
  if (count === 0) return grp;

  const plinthGeo = new THREE.BoxGeometry(1, 1, 1);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x646b75,
    roughness: 0.92,
    metalness: 0.05,
  });
  const plinthInst = new THREE.InstancedMesh(plinthGeo, plinthMat, count);
  plinthInst.receiveShadow = true;

  const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
  const bodyMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    roughness: 0.72,
    metalness: 0.08,
  });
  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, count);
  bodyInst.castShadow = !isSoftwareGl;
  bodyInst.receiveShadow = true;

  const shopGlassGeo = new THREE.BoxGeometry(1, 1, 1);
  const shopGlassMat = new THREE.MeshStandardMaterial({
    color: 0x162b3b,
    roughness: 0.18,
    metalness: 0.55,
  });
  const shopGlassInst = new THREE.InstancedMesh(shopGlassGeo, shopGlassMat, count);

  const awningGeo = new THREE.BoxGeometry(1, 1, 1);
  const awningMat = new THREE.MeshStandardMaterial({
    roughness: 0.65,
    metalness: 0.05,
  });
  const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, count);

  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  const roofMat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0.12,
  });
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, count);

  const hvacGeo = new THREE.BoxGeometry(1, 1, 1);
  const hvacMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.5,
    metalness: 0.55,
  });
  const hvacInst = new THREE.InstancedMesh(hvacGeo, hvacMat, count);

  buildings.forEach((b, i) => {
    _euler.set(0, b.yawRad, 0);
    _quat.setFromEuler(_euler);

    const plinthH = 5.5;
    _pos.set(b.x, b.y - plinthH * 0.5 + 0.45, b.z);
    _scale.set(b.widthM + 1.2, plinthH, b.depthM + 1.2);
    _mat4.compose(_pos, _quat, _scale);
    plinthInst.setMatrixAt(i, _mat4);

    const bodyH = b.heightM;
    _pos.set(b.x, b.y + 0.45 + bodyH * 0.5, b.z);
    _scale.set(b.widthM, bodyH, b.depthM);
    _mat4.compose(_pos, _quat, _scale);
    bodyInst.setMatrixAt(i, _mat4);
    bodyInst.setColorAt(i, _color.set(b.facadeHex));

    _pos.set(b.x, b.y + 2.0, b.z);
    _scale.set(b.widthM + 0.25, 2.7, b.depthM + 0.25);
    _mat4.compose(_pos, _quat, _scale);
    shopGlassInst.setMatrixAt(i, _mat4);

    _pos.set(b.x, b.y + 3.55, b.z);
    _scale.set(b.widthM + 1.8, 0.45, b.depthM + 1.8);
    _mat4.compose(_pos, _quat, _scale);
    awningInst.setMatrixAt(i, _mat4);
    awningInst.setColorAt(i, _color.set(b.accentHex));

    _pos.set(b.x, b.y + 0.45 + bodyH + 0.45, b.z);
    _scale.set(b.widthM + 0.8, 0.9, b.depthM + 0.8);
    _mat4.compose(_pos, _quat, _scale);
    roofInst.setMatrixAt(i, _mat4);
    roofInst.setColorAt(i, _color.set(b.roofHex));

    _pos.set(b.x, b.y + 0.45 + bodyH + 1.55, b.z);
    _scale.set(b.widthM * 0.28, 1.4, b.depthM * 0.28);
    _mat4.compose(_pos, _quat, _scale);
    hvacInst.setMatrixAt(i, _mat4);
  });

  [plinthInst, bodyInst, shopGlassInst, awningInst, roofInst, hvacInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);
  });

  return grp;
}

function buildTownParks(
  parks: ParkPlazaSpec[],
  sidewalkTex: THREE.Texture
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'TownParks';

  const stoneMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.88,
    metalness: 0.04,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x3b6e3f,
    roughness: 0.9,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.14,
    metalness: 0.25,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.35,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3d7a47, roughness: 0.82 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x8c5a32, roughness: 0.78 });

  for (const park of parks) {
    const pGrp = new THREE.Group();
    pGrp.position.set(park.x, park.y, park.z);

    const lawn = new THREE.Mesh(
      new THREE.CylinderGeometry(park.radiusM, park.radiusM + 3, 2.8, 24),
      grassMat
    );
    lawn.position.y = -1.15;
    pGrp.add(lawn);

    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 25, 0.55, 8),
      stoneMat
    );
    plaza.position.y = 0.25;
    pGrp.add(plaza);

    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(6.8, 7.2, 1.1, 20),
      stoneMat
    );
    basin.position.y = 0.85;
    pGrp.add(basin);

    const fountainWater = new THREE.Mesh(
      new THREE.CylinderGeometry(6.0, 6.0, 0.2, 20),
      waterMat
    );
    fountainWater.position.y = 1.35;
    pGrp.add(fountainWater);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const bx = Math.cos(ang) * 18.5;
      const bz = Math.sin(ang) * 18.5;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 1.1), benchMat);
      bench.position.set(bx, 0.75, bz);
      bench.rotation.y = -ang + Math.PI * 0.5;
      pGrp.add(bench);

      const tx = Math.cos(ang + 0.35) * 34;
      const tz = Math.sin(ang + 0.35) * 34;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 4.8, 7), trunkMat);
      trunk.position.set(tx, 2.5, tz);
      const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(3.6, 1), leafMat);
      canopy.position.set(tx, 6.2, tz);
      pGrp.add(trunk, canopy);
    }

    grp.add(pGrp);
  }

  return grp;
}

function buildCoastalResortStructures(
  facilities: CoastalFacilitySpec[],
  woodDeckTex: THREE.Texture,
  bambooCanopyTex: THREE.Texture,
  isSoftwareGl: boolean
): { group: THREE.Group; mooredBoats: THREE.Group[] } {
  const grp = new THREE.Group();
  grp.name = 'CoastalTouristResort';
  const mooredBoats: THREE.Group[] = [];

  const woodMat = new THREE.MeshStandardMaterial({
    map: woodDeckTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const timberPostMat = new THREE.MeshStandardMaterial({
    color: 0x5d3d24,
    roughness: 0.88,
  });
  const bambooMat = new THREE.MeshStandardMaterial({
    map: bambooCanopyTex,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const whiteStuccoMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe6,
    roughness: 0.65,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a4c,
    roughness: 0.16,
    metalness: 0.45,
  });
  const lifeguardMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.55,
  });
  const redAccentMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.5,
  });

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
      _pos.set(d.x, d.y + 0.55, d.z);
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
        _partOffset.set(cx, -1.6, cz).applyQuaternion(_quat).add(_pos);
        _scale.set(1, 3.8, 1);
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
    const canopyMat = new THREE.MeshStandardMaterial({
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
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
  for (const v of venues) {
    const vGrp = new THREE.Group();
    vGrp.position.set(v.x, v.y, v.z);
    vGrp.rotation.y = v.yawRad;

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(v.widthM + 1.5, 4.2, v.depthM + 1.5),
      timberPostMat
    );
    plinth.position.y = -1.75;
    vGrp.add(plinth);

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(v.widthM + 1.2, 0.45, v.depthM + 1.2),
      woodMat
    );
    deck.position.y = 0.45;
    vGrp.add(deck);

    if (v.kind === 'beach_cafe') {
      const barCore = new THREE.Mesh(
        new THREE.BoxGeometry(v.widthM * 0.48, 3.2, v.depthM * 0.48),
        whiteStuccoMat
      );
      barCore.position.set(-v.widthM * 0.16, 2.2, 0);
      vGrp.add(barCore);

      const frontGlass = new THREE.Mesh(
        new THREE.BoxGeometry(v.widthM * 0.5, 2.2, v.depthM * 0.5),
        glassMat
      );
      frontGlass.position.set(-v.widthM * 0.16, 2.1, 0);
      vGrp.add(frontGlass);

      const postGeo = new THREE.CylinderGeometry(0.18, 0.22, 4.0, 6);
      for (const px of [-v.widthM * 0.44, 0, v.widthM * 0.44]) {
        for (const pz of [-v.depthM * 0.42, v.depthM * 0.42]) {
          const post = new THREE.Mesh(postGeo, timberPostMat);
          post.position.set(px, 2.5, pz);
          vGrp.add(post);
        }
      }

      const canopy = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(v.widthM, v.depthM) * 0.72, 2.3, 4),
        bambooMat
      );
      canopy.rotation.y = Math.PI * 0.25;
      canopy.position.y = 5.4;
      canopy.castShadow = !isSoftwareGl;
      vGrp.add(canopy);

      for (const tz of [-3.2, 3.2]) {
        const table = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.14, 10), woodMat);
        table.position.set(v.widthM * 0.26, 1.35, tz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.75, 6), timberPostMat);
        leg.position.set(v.widthM * 0.26, 0.95, tz);
        vGrp.add(table, leg);
      }
    } else {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(v.widthM * 0.85, 3.6, v.depthM * 0.8),
        whiteStuccoMat
      );
      body.position.y = 2.4;
      vGrp.add(body);

      const windowBand = new THREE.Mesh(
        new THREE.BoxGeometry(v.widthM * 0.87, 1.8, v.depthM * 0.82),
        glassMat
      );
      windowBand.position.y = 2.2;
      vGrp.add(windowBand);

      const awningMat = new THREE.MeshStandardMaterial({
        color: v.colorHex,
        roughness: 0.55,
      });
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(v.widthM * 1.05, 0.45, v.depthM * 1.05),
        awningMat
      );
      awning.position.y = 4.35;
      vGrp.add(awning);
    }

    grp.add(vGrp);
  }

  const towers = facilities.filter((f) => f.kind === 'lifeguard_tower');
  for (const t of towers) {
    const tGrp = new THREE.Group();
    tGrp.position.set(t.x, t.y, t.z);
    tGrp.rotation.y = t.yawRad;

    const legGeo = new THREE.BoxGeometry(0.28, 5.2, 0.28);
    for (const sx of [-1.6, 1.6]) {
      for (const sz of [-1.6, 1.6]) {
        const leg = new THREE.Mesh(legGeo, timberPostMat);
        leg.position.set(sx, 1.2, sz);
        tGrp.add(leg);
      }
    }
    const platform = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.4, 4.2), woodMat);
    platform.position.y = 3.7;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.5, 3.1), lifeguardMat);
    cabin.position.y = 5.1;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.25, 4), redAccentMat);
    roof.rotation.y = Math.PI * 0.25;
    roof.position.y = 6.9;
    tGrp.add(platform, cabin, roof);
    grp.add(tGrp);
  }

  const piers = facilities.filter((f) => f.kind === 'tourist_pier');
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const boatStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 });
  for (const p of piers) {
    const pGrp = new THREE.Group();
    pGrp.position.set(p.x, p.y, p.z);
    pGrp.rotation.y = p.yawRad;

    const mainDeck = new THREE.Mesh(new THREE.BoxGeometry(p.widthM, 0.55, p.depthM), woodMat);
    mainDeck.position.y = 0.2;
    pGrp.add(mainDeck);

    const postGeo = new THREE.CylinderGeometry(0.32, 0.34, 9.5, 7);
    const numPairs = Math.max(3, Math.floor(p.widthM / 7));
    for (let k = 0; k <= numPairs; k++) {
      const px = -p.widthM * 0.46 + (k / numPairs) * p.widthM * 0.92;
      for (const sz of [-p.depthM * 0.42, p.depthM * 0.42]) {
        const post = new THREE.Mesh(postGeo, timberPostMat);
        post.position.set(px, -3.5, sz);
        pGrp.add(post);
      }
    }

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

    grp.add(pGrp);
  }

  return { group: grp, mooredBoats };
}

export function createUrbanAndCoastSystem(
  scenario: ScenarioDefinition,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): UrbanAndCoastSystem {
  const plan = generateWorldInfrastructure(scenario);
  const group = new THREE.Group();
  group.name = 'UrbanAndCoastalResortSystem';

  const textures = createProceduralTextures(maxAnisotropy);
  const disposables: Array<{ dispose: () => void }> = [
    textures.asphaltTex,
    textures.sidewalkTex,
    textures.facadeTex,
    textures.woodDeckTex,
    textures.bambooCanopyTex,
  ];

  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltTex,
    roughness: 0.88,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkTex,
    roughness: 0.92,
    metalness: 0.02,
  });
  const bridgeSteelMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.42,
    metalness: 0.72,
  });
  const bridgeConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.88,
    metalness: 0.05,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.5,
    metalness: 0.65,
  });
  disposables.push(roadMat, curbMat, bridgeSteelMat, bridgeConcreteMat, railMat);

  for (const road of plan.roads) {
    if (road.points.length < 2) continue;
    const roadGeo = buildRoadRibbonGeometry(road);
    const curbGeo = buildCurbSkirtGeometry(road);
    disposables.push(roadGeo, curbGeo);

    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    group.add(curbMesh, roadMesh);

    if (road.isBridge) {
      group.add(
        buildValleyArchBridgeDetails(road, bridgeConcreteMat, bridgeSteelMat, railMat)
      );
    }
  }

  const buildingsGroup = populateTownBuildings(plan.buildings, textures.facadeTex, isSoftwareGl);
  const parksGroup = buildTownParks(plan.parks, textures.sidewalkTex);
  group.add(buildingsGroup, parksGroup);

  const resort = buildCoastalResortStructures(
    plan.coastalFacilities,
    textures.woodDeckTex,
    textures.bambooCanopyTex,
    isSoftwareGl
  );
  group.add(resort.group);

  if (plan.streetLamps.length > 0) {
    const lampCount = plan.streetLamps.length;
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 7.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.7,
    });
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);

    const headGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const headInst = new THREE.InstancedMesh(headGeo, headMat, lampCount);
    disposables.push(poleGeo, poleMat, headGeo, headMat);

    plan.streetLamps.forEach((lamp, i) => {
      _euler.set(0, lamp.yawRad, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      _pos.set(lamp.x, lamp.y + 3.4, lamp.z);
      _mat4.compose(_pos, _quat, _scale);
      poleInst.setMatrixAt(i, _mat4);

      _pos.set(lamp.x + Math.cos(lamp.yawRad) * 0.9, lamp.y + 7.1, lamp.z + Math.sin(lamp.yawRad) * 0.9);
      _mat4.compose(_pos, _quat, _scale);
      headInst.setMatrixAt(i, _mat4);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    poleInst.computeBoundingSphere();
    headInst.instanceMatrix.needsUpdate = true;
    headInst.computeBoundingSphere();
    group.add(poleInst, headInst);
  }

  const pedTorsoGeo = new THREE.BoxGeometry(0.62, 0.95, 0.42);
  const pedHeadGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const pedLimbGeo = new THREE.BoxGeometry(0.22, 0.88, 0.22);
  pedLimbGeo.translate(0, -0.44, 0);

  const pedShirtMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
  const pedSkinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.65 });
  const pedShortsMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.03 });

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
  disposables.push(pedTorsoGeo, pedHeadGeo, pedLimbGeo, pedShirtMat, pedSkinMat, pedShortsMat);

  const vehChassisGeo = new THREE.BoxGeometry(1, 1, 1);
  const vehCabinGeo = new THREE.BoxGeometry(1, 1, 1);
  const vehWheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.34, 12);
  vehWheelGeo.rotateX(Math.PI * 0.5);
  const vehLightGeo = new THREE.BoxGeometry(0.18, 0.24, 0.38);

  const vehChassisMat = new THREE.MeshStandardMaterial({ roughness: 0.36, metalness: 0.55 });
  const vehCabinMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.14,
    metalness: 0.7,
  });
  const vehWheelMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.86,
    metalness: 0.1,
  });
  const vehHeadMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const vehTailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  const vehChassisInst = new THREE.InstancedMesh(vehChassisGeo, vehChassisMat, MAX_VEHICLES);
  const vehCabinInst = new THREE.InstancedMesh(vehCabinGeo, vehCabinMat, MAX_VEHICLES);
  const vehWheelInst = new THREE.InstancedMesh(vehWheelGeo, vehWheelMat, MAX_VEHICLES * 4);
  const vehHeadInst = new THREE.InstancedMesh(vehLightGeo, vehHeadMat, MAX_VEHICLES * 2);
  const vehTailInst = new THREE.InstancedMesh(vehLightGeo, vehTailMat, MAX_VEHICLES * 2);

  [vehChassisInst, vehCabinInst, vehWheelInst, vehHeadInst, vehTailInst].forEach((m) => {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  });
  disposables.push(
    vehChassisGeo,
    vehCabinGeo,
    vehWheelGeo,
    vehLightGeo,
    vehChassisMat,
    vehCabinMat,
    vehWheelMat,
    vehHeadMat,
    vehTailMat
  );

  const getVehicleDims = (kind: VehicleKind): [number, number, number, number] => {
    switch (kind) {
      case 'bus':
        return [10.4, 1.85, 2.75, 1.35];
      case 'shuttle_van':
        return [6.3, 1.35, 2.35, 1.05];
      case 'suv':
        return [5.2, 1.05, 2.25, 0.9];
      case 'patrol':
        return [5.1, 0.88, 2.15, 0.78];
      default:
        return [4.7, 0.82, 2.05, 0.72];
    }
  };

  function update(worldLife: WorldLifeState, elapsed: number) {
    for (let bi = 0; bi < resort.mooredBoats.length; bi++) {
      const boat = resort.mooredBoats[bi];
      boat.position.y = 0.22 + Math.sin(elapsed * 2.1 + bi * 1.4) * 0.18;
      boat.rotation.z = Math.sin(elapsed * 1.6 + bi) * 0.04;
    }

    const pedCount = Math.min(MAX_PEDESTRIANS, worldLife.pedestrians.length);
    pedTorsoInst.count = pedCount;
    pedHeadInst.count = pedCount;
    pedArmLInst.count = pedCount;
    pedArmRInst.count = pedCount;
    pedLegLInst.count = pedCount;
    pedLegRInst.count = pedCount;

    for (let i = 0; i < pedCount; i++) {
      const npc = worldLife.pedestrians[i];
      const moving = npc.speedMps > 0.15;
      const swing = moving ? Math.sin(npc.walkPhase) * (npc.evacuating ? 0.72 : 0.45) : 0;
      const bounce = moving ? Math.abs(Math.sin(npc.walkPhase)) * 0.08 : 0;
      const lean = npc.evacuating ? -0.14 : 0;

      _euler.set(0, -npc.headingRad, lean);
      _quat.setFromEuler(_euler);
      _scale.set(1.35, 1.35, 1.35);

      const baseY = npc.y + bounce;

      _partOffset.set(0, 1.55, 0).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      pedTorsoInst.setMatrixAt(i, _mat4);
      pedTorsoInst.setColorAt(i, _color.set(npc.shirtHex));

      _partOffset.set(0, 2.38, 0).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _quat, _scale);
      pedHeadInst.setMatrixAt(i, _mat4);

      _partEuler.set(0, -npc.headingRad, lean + swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.98, -0.45).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedArmLInst.setMatrixAt(i, _mat4);
      pedArmLInst.setColorAt(i, _color.set(npc.shirtHex));

      _partEuler.set(0, -npc.headingRad, lean - swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.98, 0.45).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedArmRInst.setMatrixAt(i, _mat4);
      pedArmRInst.setColorAt(i, _color.set(npc.shirtHex));

      _partEuler.set(0, -npc.headingRad, -swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.05, -0.18).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedLegLInst.setMatrixAt(i, _mat4);
      pedLegLInst.setColorAt(i, _color.set(npc.shortsHex));

      _partEuler.set(0, -npc.headingRad, swing);
      _partQuat.setFromEuler(_partEuler);
      _partOffset.set(0, 1.05, 0.18).applyQuaternion(_quat);
      _pos.set(npc.x + _partOffset.x, baseY + _partOffset.y, npc.z + _partOffset.z);
      _mat4.compose(_pos, _partQuat, _scale);
      pedLegRInst.setMatrixAt(i, _mat4);
      pedLegRInst.setColorAt(i, _color.set(npc.shortsHex));
    }

    [pedTorsoInst, pedHeadInst, pedArmLInst, pedArmRInst, pedLegLInst, pedLegRInst].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });

    const vehCount = Math.min(MAX_VEHICLES, worldLife.vehicles.length);
    vehChassisInst.count = vehCount;
    vehCabinInst.count = vehCount;
    vehWheelInst.count = vehCount * 4;
    vehHeadInst.count = vehCount * 2;
    vehTailInst.count = vehCount * 2;

    const hazardBlinkOn = Math.floor(elapsed * 4.5) % 2 === 0;

    for (let i = 0; i < vehCount; i++) {
      const v = worldLife.vehicles[i];
      const [len, bodyH, wid, cabH] = getVehicleDims(v.kind);

      _euler.set(0, -v.headingRad, v.slopePitchRad);
      _quat.setFromEuler(_euler);

      const bodyCenterY = 0.45 + bodyH * 0.5;
      _partOffset.set(0, bodyCenterY, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
      _scale.set(len, bodyH, wid);
      _mat4.compose(_pos, _quat, _scale);
      vehChassisInst.setMatrixAt(i, _mat4);
      vehChassisInst.setColorAt(i, _color.set(v.bodyHex));

      const cabLen = v.kind === 'bus' ? len * 0.92 : v.kind === 'shuttle_van' ? len * 0.78 : len * 0.52;
      const cabOffX = v.kind === 'bus' ? 0 : -len * 0.06;
      _partOffset.set(cabOffX, 0.45 + bodyH + cabH * 0.45, 0).applyQuaternion(_quat);
      _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
      _scale.set(cabLen, cabH, wid * 0.88);
      _mat4.compose(_pos, _quat, _scale);
      vehCabinInst.setMatrixAt(i, _mat4);

      _partEuler.set(0, -v.headingRad, v.slopePitchRad - v.wheelPhase);
      _partQuat.setFromEuler(_partEuler);
      _scale.set(1, 1, 1);
      const wheelBaseX = len * 0.31;
      const wheelBaseZ = wid * 0.48;
      const wheelOffsets = [
        [wheelBaseX, 0.45, -wheelBaseZ],
        [wheelBaseX, 0.45, wheelBaseZ],
        [-wheelBaseX, 0.45, -wheelBaseZ],
        [-wheelBaseX, 0.45, wheelBaseZ],
      ];
      for (let w = 0; w < 4; w++) {
        _partOffset.set(wheelOffsets[w][0], wheelOffsets[w][1], wheelOffsets[w][2]).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _partQuat, _scale);
        vehWheelInst.setMatrixAt(i * 4 + w, _mat4);
      }

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const zOff = (sideIdx === 0 ? -1 : 1) * wid * 0.35;

        _partOffset.set(len * 0.5 + 0.04, 0.72, zOff).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        vehHeadInst.setMatrixAt(i * 2 + sideIdx, _mat4);

        _partOffset.set(-len * 0.5 - 0.04, 0.76, zOff).applyQuaternion(_quat);
        _pos.set(v.x + _partOffset.x, v.y + _partOffset.y, v.z + _partOffset.z);
        _mat4.compose(_pos, _quat, _scale);
        vehTailInst.setMatrixAt(i * 2 + sideIdx, _mat4);
        vehTailInst.setColorAt(
          i * 2 + sideIdx,
          _color.set(v.hazardLights && hazardBlinkOn ? '#f59e0b' : '#ef4444')
        );
      }
    }

    vehChassisInst.instanceMatrix.needsUpdate = true;
    if (vehChassisInst.instanceColor) vehChassisInst.instanceColor.needsUpdate = true;
    vehCabinInst.instanceMatrix.needsUpdate = true;
    vehWheelInst.instanceMatrix.needsUpdate = true;
    vehHeadInst.instanceMatrix.needsUpdate = true;
    vehTailInst.instanceMatrix.needsUpdate = true;
    if (vehTailInst.instanceColor) vehTailInst.instanceColor.needsUpdate = true;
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
    update,
    dispose,
  };
}
