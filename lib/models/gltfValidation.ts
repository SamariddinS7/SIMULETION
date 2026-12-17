export type GltfValidationResult =
  | { valid: true; format: 'glb' | 'gltf' }
  | { valid: false; reason: string };

/**
 * Validates that an ArrayBuffer is genuinely a binary GLB ("glTF" magic header)
 * or JSON GLTF file before saving to IndexedDB or passing to GLTFLoader.parse().
 * Prevents ZIP archives (PK...), Blender (.blend / Zstd / Gzip), or other unsupported
 * formats from entering the 3D library or triggering GLTFLoader JSON.parse errors.
 */
export function validateGltfBinary(
  buffer: ArrayBuffer,
  fileName?: string
): GltfValidationResult {
  const lowerName = (fileName ?? '').toLowerCase().trim();

  if (!buffer || buffer.byteLength < 12) {
    return {
      valid: false,
      reason: "Fayl bo'sh yoki shikastlangan. Yaroqli .glb yoki .gltf fayl tanlang.",
    };
  }

  const bytes = new Uint8Array(buffer);

  // 1. Binary GLB magic header: 0x67 0x6C 0x54 0x46 ("glTF")
  if (
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  ) {
    const view = new DataView(buffer);
    const version = view.getUint32(4, true);
    if (version === 2 || version === 1) {
      return { valid: true, format: 'glb' };
    }
    return {
      valid: false,
      reason: `Qo'llab-quvvatlanmaydigan GLB versiyasi (${version}). glTF 2.0 (.glb) eksport qiling.`,
    };
  }

  // 2. ZIP / compressed archive ("PK\x03\x04", "PK\x05\x06", etc.)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return {
      valid: false,
      reason:
        "ZIP arxiv (.zip) to'g'ridan-to'g'ri yuklanmaydi. Arxivni ochib ichidagi .glb/.gltf faylni tanlang yoki Blenderda File → Export → glTF 2.0 (.glb) qiling.",
    };
  }

  // 3. Blender .blend (uncompressed "BLENDER", Zstd 0x28 0xB5 0x2F 0xFD, or Gzip 0x1F 0x8B)
  const isBlenderHeader =
    bytes[0] === 0x42 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x45 &&
    bytes[3] === 0x4e &&
    bytes[4] === 0x44 &&
    bytes[5] === 0x45 &&
    bytes[6] === 0x52;
  const isZstd =
    bytes[0] === 0x28 &&
    bytes[1] === 0xb5 &&
    bytes[2] === 0x2f &&
    bytes[3] === 0xfd;
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isBlenderHeader || isZstd || isGzip || lowerName.endsWith('.blend')) {
    return {
      valid: false,
      reason:
        "Blender (.blend) fayli brauzerda to'g'ridan-to'g'ri ochilmaydi. Uni Blenderda File → Export → glTF 2.0 (.glb) formatiga eksport qilib yuklang.",
    };
  }

  // 4. Reject known non-glTF 3D extensions early with helpful message
  if (
    lowerName.endsWith('.zip') ||
    lowerName.endsWith('.rar') ||
    lowerName.endsWith('.7z')
  ) {
    return {
      valid: false,
      reason:
        "Arxiv fayl (.zip/.rar/.7z) qo'llab-quvvatlanmaydi. Ichidan .glb yoki .gltf faylni ajratib yuklang.",
    };
  }
  if (
    lowerName.endsWith('.fbx') ||
    lowerName.endsWith('.obj') ||
    lowerName.endsWith('.stl') ||
    lowerName.endsWith('.dae')
  ) {
    return {
      valid: false,
      reason:
        "Faqat .GLB yoki .GLTF formatlari qo'llab-quvvatlanadi. Modelni Blenderda glTF 2.0 (.glb) formatiga o'girib yuklang.",
    };
  }

  // 5. JSON glTF (.gltf): must decode as UTF-8 JSON object
  try {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const text = decoder.decode(bytes).replace(/^\uFEFF/, '').trim();
    if (!text.startsWith('{')) {
      return {
        valid: false,
        reason:
          "Noto'g'ri fayl formati. Faqat yaroqli .GLB (binary glTF) yoki .GLTF (JSON) fayl yuklang.",
      };
    }
    const parsed = JSON.parse(text) as Record<string, unknown> | null;
    if (
      parsed &&
      typeof parsed === 'object' &&
      ('asset' in parsed || 'scenes' in parsed || 'nodes' in parsed || 'meshes' in parsed)
    ) {
      return { valid: true, format: 'gltf' };
    }
    return {
      valid: false,
      reason:
        "JSON fayl glTF tuzilmasiga mos emas (asset/scenes/meshes topilmadi).",
    };
  } catch {
    return {
      valid: false,
      reason:
        "Faylni .GLB yoki .GLTF sifatida o'qib bo'lmadi. Iltimos, yaroqli .glb yoki .gltf fayl yuklang.",
    };
  }
}
