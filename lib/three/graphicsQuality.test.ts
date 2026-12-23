import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveGraphicsQuality } from '@/lib/three/graphicsQuality';

describe('GraphicsQuality & PBR Texture Manifest', () => {
  test('software WebGL disables CSM, GTAO, shadows, and post-processing regardless of preset', () => {
    for (const preset of ['low', 'medium', 'high'] as const) {
      const q = resolveGraphicsQuality(preset, true);
      expect(q.isSoftwareGl).toBe(true);
      expect(q.csmEnabled).toBe(false);
      expect(q.aoEnabled).toBe(false);
      expect(q.shadowsEnabled).toBe(false);
      expect(q.postProcessEnabled).toBe(false);
      expect(q.refractionEnabled).toBe(false);
      expect(q.causticsEnabled).toBe(false);
      expect(q.pixelRatioCap).toBe(1.0);
    }
  });

  test('hardware WebGL presets scale CSM cascades and GTAO properly', () => {
    const low = resolveGraphicsQuality('low', false);
    expect(low.shadowsEnabled).toBe(true);
    expect(low.csmEnabled).toBe(false);
    expect(low.aoEnabled).toBe(false);

    const med = resolveGraphicsQuality('medium', false);
    expect(med.csmEnabled).toBe(true);
    expect(med.csmCascades).toBe(2);
    expect(med.aoEnabled).toBe(true);
    expect(med.aoSamples).toBe(8);

    const high = resolveGraphicsQuality('high', false);
    expect(high.csmEnabled).toBe(true);
    expect(high.csmCascades).toBe(3);
    expect(high.csmShadowMapSize).toBe(2048);
    expect(high.aoEnabled).toBe(true);
    expect(high.aoSamples).toBe(16);
  });

  test('public/textures/manifest.json parses cleanly without broken overrides', () => {
    const raw = readFileSync(join(process.cwd(), 'public/textures/manifest.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version: number; overrides?: Record<string, unknown> };
    expect(parsed.version).toBe(1);
    expect(typeof parsed.overrides).toBe('object');
  });
});
