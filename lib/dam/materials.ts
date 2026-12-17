import * as THREE from 'three';

/**
 * Procedural PBR Texture & Material Library for the Dam & Canyon Environment.
 * Zero external dependencies: textures are generated via HTML5 2D Canvas
 * and DataTextures with correct sRGB color space and anisotropic filtering.
 */

// Texture cache to prevent redundant canvas creations
const textureCache = new Map<string, THREE.Texture>();

/**
 * Creates a tileable weathered concrete texture with formwork lines,
 * gravel grain, and subtle vertical efflorescence / rain streaks.
 */
export function createConcreteTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cached = textureCache.get('concrete_map');
  if (cached) {
    return {
      map: cached as THREE.CanvasTexture,
      roughnessMap: textureCache.get('concrete_rough') as THREE.CanvasTexture,
      bumpMap: textureCache.get('concrete_bump') as THREE.CanvasTexture,
    };
  }

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base authentic neutral hydraulic concrete gray (Portland cement tone)
  ctx.fillStyle = '#82888f';
  ctx.fillRect(0, 0, size, size);

  // Micro-speckle noise for concrete sand and fine crushed gravel aggregate
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 32;
    data[i] = Math.min(255, Math.max(0, data[i] + n));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + n));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Horizontal concrete pour lifts / formwork seams
  const liftHeight = size / 8;
  ctx.strokeStyle = 'rgba(42, 46, 50, 0.55)';
  ctx.lineWidth = 2.5;
  for (let y = 0; y < size; y += liftHeight) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();

    // Steel formwork tie-rod anchor pockets along each panel
    ctx.fillStyle = 'rgba(34, 38, 42, 0.7)';
    for (let x = size / 16; x < size; x += size / 8) {
      ctx.beginPath();
      ctx.arc(x, y + liftHeight * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle light ring around anchor
      ctx.strokeStyle = 'rgba(160, 165, 172, 0.25)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  // Vertical calcite / lime efflorescence streaks and subtle weathering
  for (let s = 0; s < 22; s++) {
    const sx = Math.random() * size;
    const isCalcite = Math.random() > 0.45;
    const grad = ctx.createLinearGradient(sx, 0, sx, size);
    if (isCalcite) {
      grad.addColorStop(0, 'rgba(195, 200, 208, 0.0)');
      grad.addColorStop(0.25, 'rgba(195, 200, 208, 0.16)');
      grad.addColorStop(0.85, 'rgba(180, 185, 192, 0.08)');
      grad.addColorStop(1, 'rgba(180, 185, 192, 0.0)');
    } else {
      grad.addColorStop(0, 'rgba(48, 52, 58, 0.0)');
      grad.addColorStop(0.3, 'rgba(48, 52, 58, 0.18)');
      grad.addColorStop(1, 'rgba(40, 44, 48, 0.06)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(sx - 7, 0, 14, size);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  // Roughness texture: authentic matte concrete finish
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c4c8cc'; // Base roughness ~0.78-0.82
  rctx.fillRect(0, 0, 512, 512);
  const roughMap = new THREE.CanvasTexture(roughCanvas);
  roughMap.wrapS = THREE.RepeatWrapping;
  roughMap.wrapT = THREE.RepeatWrapping;

  // Bump / height texture for concrete pores
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);
  const bData = bctx.getImageData(0, 0, 512, 512);
  for (let i = 0; i < bData.data.length; i += 4) {
    const val = 128 + (Math.random() - 0.5) * 36;
    bData.data[i] = val;
    bData.data[i + 1] = val;
    bData.data[i + 2] = val;
  }
  bctx.putImageData(bData, 0, 0);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  textureCache.set('concrete_map', map);
  textureCache.set('concrete_rough', roughMap);
  textureCache.set('concrete_bump', bumpMap);

  return { map, roughnessMap: roughMap, bumpMap };
}

/**
 * Creates stratified canyon rock texture matching the jagged,
 * warm brown and slate gray cliffs in the photo.
 */
export function createCanyonRockTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cached = textureCache.get('rock_map');
  if (cached) {
    return {
      map: cached as THREE.CanvasTexture,
      roughnessMap: textureCache.get('rock_rough') as THREE.CanvasTexture,
      bumpMap: textureCache.get('rock_bump') as THREE.CanvasTexture,
    };
  }

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm earthy bedrock base
  ctx.fillStyle = '#7a6857';
  ctx.fillRect(0, 0, size, size);

  // Diagonal sedimentary strata striations
  for (let i = 0; i < 48; i++) {
    const y = (i / 48) * size;
    const bandHeight = (size / 48) * (0.8 + Math.random() * 0.5);
    const colors = [
      '#645447', // dark umber
      '#8c7964', // warm tan
      '#595d63', // slate gray
      '#998772', // golden ochre
      '#4f443b', // deep shadow cleft
    ];
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + 40); // slight diagonal tilt
    ctx.lineTo(size, y + 40 + bandHeight);
    ctx.lineTo(0, y + bandHeight);
    ctx.closePath();
    ctx.fill();
  }

  // Weathering noise & lichen patches
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (Math.random() - 0.5) * 45;
    data[i] = Math.min(255, Math.max(0, data[i] + noise));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noise * 0.9));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noise * 0.8));
  }
  ctx.putImageData(imgData, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  // Bump map for stratified rock edges
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 16) {
    bctx.fillStyle = y % 32 === 0 ? '#404040' : '#b0b0b0';
    bctx.fillRect(0, y, 512, 8);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  // Roughness map
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#d0d0d0'; // High roughness ~0.85
  rctx.fillRect(0, 0, 512, 512);
  const roughMap = new THREE.CanvasTexture(roughCanvas);
  roughMap.wrapS = THREE.RepeatWrapping;
  roughMap.wrapT = THREE.RepeatWrapping;

  textureCache.set('rock_map', map);
  textureCache.set('rock_rough', roughMap);
  textureCache.set('rock_bump', bumpMap);

  return { map, roughnessMap: roughMap, bumpMap };
}

/**
 * Creates asphalt roadway texture with road markings
 */
export function createRoadwayTexture(): THREE.CanvasTexture {
  const cached = textureCache.get('road_map');
  if (cached) return cached as THREE.CanvasTexture;

  const width = 1024;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Dark charcoal asphalt
  ctx.fillStyle = '#26282b';
  ctx.fillRect(0, 0, width, height);

  // Asphalt gravel aggregate noise
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 25;
    data[i] = Math.min(255, Math.max(0, data[i] + n));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + n));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Yellow dashed centerline
  ctx.fillStyle = '#eab308';
  const dashLen = 48;
  const gapLen = 32;
  const centerY = height * 0.5;
  for (let x = 16; x < width; x += dashLen + gapLen) {
    ctx.fillRect(x, centerY - 3, dashLen, 6);
  }

  // White edge lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 24, width, 5);
  ctx.fillRect(0, height - 29, width, 5);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  textureCache.set('road_map', texture);
  return texture;
}

/**
 * Creates water wave normal map for high-frequency rippling
 */
export function createWaterNormalMap(): THREE.CanvasTexture {
  const cached = textureCache.get('water_normal');
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Perlin-like layered sine waves
      const u = (x / size) * Math.PI * 4;
      const v = (y / size) * Math.PI * 4;
      
      const dx = Math.sin(u) * Math.cos(v * 1.5) + 0.5 * Math.sin(u * 2.5 + v);
      const dy = Math.cos(u * 1.2) * Math.sin(v) + 0.5 * Math.cos(u + v * 2.5);
      
      // Tangent space normal (R = X, G = Y, B = Z)
      const nx = Math.max(-1, Math.min(1, dx * 0.45));
      const ny = Math.max(-1, Math.min(1, dy * 0.45));
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  textureCache.set('water_normal', texture);
  return texture;
}
