import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { buildTerrainGeometry } from '../three/terrainMesh';
import { TerrainData, TerrainParams } from './types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ============================================================================
// Pure 16-bit Grayscale PNG Encoder (IHDR bitDepth=16, colorType=0, stored zlib)
// ============================================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

/**
 * Encodes TerrainData elevations into a standards-compliant 16-bit grayscale PNG binary.
 * Pixel value 0 = minElevationM, 65535 = maxElevationM.
 */
export function encode16BitPngHeightmap(data: TerrainData): Uint8Array {
  const { cols, rows, elevations, stats } = data;
  const minE = stats.minElevationM;
  const span = Math.max(1, stats.maxElevationM - minE);

  // Raw scanlines: 1 filter byte (0) + cols * 2 bytes per row (big-endian uint16)
  const stride = 1 + cols * 2;
  const raw = new Uint8Array(rows * stride);

  for (let r = 0; r < rows; r++) {
    const rowStart = r * stride;
    raw[rowStart] = 0; // filter type None
    for (let c = 0; c < cols; c++) {
      const e = elevations[r * cols + c];
      const norm = Math.max(0, Math.min(1, (e - minE) / span));
      const val = Math.round(norm * 65535);
      const off = rowStart + 1 + c * 2;
      raw[off] = (val >> 8) & 0xff;
      raw[off + 1] = val & 0xff;
    }
  }

  // Wrap raw scanlines into stored DEFLATE blocks inside a zlib stream
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const zlibLen = 2 + raw.length + blockCount * 5 + 4;
  const zlib = new Uint8Array(zlibLen);
  let p = 0;
  zlib[p++] = 0x78; // CMF: deflate, 32K window
  zlib[p++] = 0x01; // FLG: no dict, FCHECK valid (0x7801 % 31 == 0)

  let offset = 0;
  for (let b = 0; b < blockCount; b++) {
    const len = Math.min(maxBlock, raw.length - offset);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    zlib[p++] = isFinal;
    zlib[p++] = len & 0xff;
    zlib[p++] = (len >> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[p++] = nlen & 0xff;
    zlib[p++] = (nlen >> 8) & 0xff;
    zlib.set(raw.subarray(offset, offset + len), p);
    p += len;
    offset += len;
  }

  const adler = adler32(raw);
  const zView = new DataView(zlib.buffer);
  zView.setUint32(p, adler, false);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, cols, false);
  ihdrView.setUint32(4, rows, false);
  ihdr[8] = 16; // 16-bit depth
  ihdr[9] = 0;  // grayscale
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // no interlace

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', zlib);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(
    sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let k = 0;
  png.set(sig, k); k += sig.length;
  png.set(ihdrChunk, k); k += ihdrChunk.length;
  png.set(idatChunk, k); k += idatChunk.length;
  png.set(iendChunk, k);
  return png;
}

export function exportHeightmap16BitPng(data: TerrainData, seed: number) {
  const pngBytes = encode16BitPngHeightmap(data);
  const blob = new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
  triggerDownload(blob, `alpinetwin_heightmap_16bit_seed${seed}.png`);
}

// ============================================================================
// Metric-Scale OBJ Export (1 unit = 1 meter)
// ============================================================================
export function exportTerrainOBJ(data: TerrainData, seed: number) {
  const geo = buildTerrainGeometry(data, 1.0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  mesh.name = 'AlpineTwinTerrain_Meters';
  const exporter = new OBJExporter();
  const objText = exporter.parse(mesh);
  geo.dispose();
  (mesh.material as THREE.Material).dispose();
  const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `alpinetwin_terrain_10kmx6km_seed${seed}.obj`);
}

// ============================================================================
// Metric-Scale Binary GLTF (.glb) Export (1 unit = 1 meter)
// ============================================================================
export async function exportTerrainGLB(
  data: TerrainData,
  params: TerrainParams
): Promise<void> {
  const geo = buildTerrainGeometry(data, 1.0);
  // Bake clean elevation-based vertex colors into exported GLB so viewers show full color immediately
  const pos = geo.attributes.position;
  const elev = geo.attributes.aElevation;
  const slope = geo.attributes.aSlopeDeg;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const e = elev.getX(i);
    const sl = slope.getX(i);
    if (e <= params.seaLevelM) {
      c.setHex(0x134e6f);
    } else if (e <= params.seaLevelM + 14) {
      c.setHex(0xd4c298);
    } else if (e > 2500 && sl < 38) {
      c.setHex(0xf1f6fb);
    } else if (e > 1350 || sl > 34) {
      c.setHex(0x646b75);
    } else {
      c.setHex(0x3a632b);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })
  );
  mesh.name = 'AlpineTwinTerrain_10kmx6km';

  const exporter = new GLTFExporter();
  const glb = await exporter.parseAsync(mesh, { binary: true });
  geo.dispose();
  (mesh.material as THREE.Material).dispose();

  const blob = new Blob([glb as ArrayBuffer], { type: 'model/gltf-binary' });
  triggerDownload(blob, `alpinetwin_terrain_seed${params.seed}.glb`);
}

// ============================================================================
// CSV Elevation Grid Export
// ============================================================================
export function buildTerrainCsvString(data: TerrainData, maxStride = 2): string {
  const { cols, rows, widthM, depthM, elevations, slopesDeg, flowAccum } = data;
  const step = Math.max(1, Math.ceil(Math.max(cols, rows) / 160));
  const effStep = Math.min(maxStride, step);

  const lines: string[] = ['x_m,z_m,elevation_m,slope_deg,flow_accum'];
  for (let r = 0; r < rows; r += effStep) {
    const zM = -depthM * 0.5 + (r / (rows - 1)) * depthM;
    for (let c = 0; c < cols; c += effStep) {
      const xM = -widthM * 0.5 + (c / (cols - 1)) * widthM;
      const idx = r * cols + c;
      lines.push(
        `${xM.toFixed(1)},${zM.toFixed(1)},${elevations[idx].toFixed(2)},${slopesDeg[idx].toFixed(2)},${flowAccum[idx].toFixed(4)}`
      );
    }
  }
  return lines.join('\n');
}

export function exportTerrainCSV(data: TerrainData, seed: number) {
  const csv = buildTerrainCsvString(data, 2);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `alpinetwin_elevation_seed${seed}.csv`);
}

// ============================================================================
// JSON Simulation Configuration & Stats Export
// ============================================================================
export function exportConfigJSON(params: TerrainParams, data: TerrainData) {
  const payload = {
    schema: 'alpinetwin-3d-v1',
    exportedAt: new Date().toISOString(),
    coordinateSystem: {
      units: 'meters',
      xRangeM: [-params.widthM * 0.5, params.widthM * 0.5],
      zRangeM: [-params.depthM * 0.5, params.depthM * 0.5],
      verticalAxis: '+Y',
    },
    parameters: params,
    statistics: data.stats,
    riverNetwork: {
      mainRiverWaypoints: data.riverPath.length,
      tributaryCount: data.tributaryPaths.length,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownload(blob, `alpinetwin_config_seed${params.seed}.json`);
}
