/**
 * Physically Driven Water Surface Material with Depth Absorption, Turbidity, Foam, Reflection, Refraction & GPU Texture Mode
 */

import * as THREE from 'three';

export interface SolverWaterShaderUniforms {
  uTime: { value: number };
  uTurbidity: { value: number };
  uWindSpeed: { value: number };
  uWindDirRad: { value: number };
  uEnableReflection: { value: number };
  uEnableRefraction: { value: number };
  uShowFoam: { value: number };
  uHeatmapMode: { value: number };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uUseGpuTex: { value: number };
  uGpuStateTex: { value: THREE.Texture | null };
  uGpuBedTex: { value: THREE.Texture | null };
  uDomainBounds: { value: THREE.Vector4 };
  uGpuGridSize: { value: THREE.Vector2 };
}

export function createSolverWaterMaterial(
  horizonColorHex = 0x82a9cf,
  fogDensity = 0.0016
): { material: THREE.ShaderMaterial; uniforms: SolverWaterShaderUniforms } {
  const uniforms: SolverWaterShaderUniforms = {
    uTime: { value: 0 },
    uTurbidity: { value: 0.22 },
    uWindSpeed: { value: 4.5 },
    uWindDirRad: { value: 0.4 },
    uEnableReflection: { value: 1.0 },
    uEnableRefraction: { value: 1.0 },
    uShowFoam: { value: 1.0 },
    uHeatmapMode: { value: 0.0 },
    uFogColor: { value: new THREE.Color(horizonColorHex) },
    uFogDensity: { value: fogDensity },
    uUseGpuTex: { value: 0.0 },
    uGpuStateTex: { value: null },
    uGpuBedTex: { value: null },
    uDomainBounds: { value: new THREE.Vector4(-230, 230, -360, 360) },
    uGpuGridSize: { value: new THREE.Vector2(96, 144) },
  };

  const vertexShader = `
    attribute float aDepth;
    attribute float aSpeed;
    attribute float aFoam;
    attribute float aFroude;

    uniform float uTime;
    uniform float uWindSpeed;
    uniform float uWindDirRad;
    uniform float uUseGpuTex;
    uniform sampler2D uGpuStateTex;
    uniform sampler2D uGpuBedTex;
    uniform vec4 uDomainBounds;
    uniform vec2 uGpuGridSize;

    varying float vDepth;
    varying float vSpeed;
    varying float vFoam;
    varying float vFroude;
    varying vec3 vWorldPos;
    varying vec3 vNormal;

    vec4 sampleBilinearTex(sampler2D tex, vec2 uv, vec2 gridSize) {
      vec2 f = uv * gridSize - vec2(0.5);
      vec2 i0 = floor(f);
      vec2 w = clamp(f - i0, vec2(0.0), vec2(1.0));
      vec2 texel = vec2(1.0) / max(gridSize, vec2(1.0));
      vec2 uv00 = clamp((i0 + vec2(0.5)) * texel, vec2(0.5) * texel, vec2(1.0) - vec2(0.5) * texel);
      vec2 uv10 = clamp((i0 + vec2(1.5, 0.5)) * texel, vec2(0.5) * texel, vec2(1.0) - vec2(0.5) * texel);
      vec2 uv01 = clamp((i0 + vec2(0.5, 1.5)) * texel, vec2(0.5) * texel, vec2(1.0) - vec2(0.5) * texel);
      vec2 uv11 = clamp((i0 + vec2(1.5, 1.5)) * texel, vec2(0.5) * texel, vec2(1.0) - vec2(0.5) * texel);
      vec4 c0 = mix(texture2D(tex, uv00), texture2D(tex, uv10), w.x);
      vec4 c1 = mix(texture2D(tex, uv01), texture2D(tex, uv11), w.x);
      return mix(c0, c1, w.y);
    }

    void main() {
      vec3 pos = position;
      vec3 norm = normal;

      if (uUseGpuTex > 0.5) {
        vec2 domUv = clamp(
          vec2(
            (pos.x - uDomainBounds.x) / max(1.0, uDomainBounds.y - uDomainBounds.x),
            (pos.z - uDomainBounds.z) / max(1.0, uDomainBounds.w - uDomainBounds.z)
          ),
          vec2(0.0),
          vec2(1.0)
        );
        vec4 st = sampleBilinearTex(uGpuStateTex, domUv, uGpuGridSize);
        vec4 bd = sampleBilinearTex(uGpuBedTex, domUv, uGpuGridSize);
        float h = max(0.0, st.x);
        float zb = bd.x;

        if (bd.z > 0.5 || h <= 0.01) {
          pos.y = zb - 0.15;
          vDepth = 0.0;
          vSpeed = 0.0;
          vFoam = 0.0;
          vFroude = 0.0;
          norm = vec3(0.0, 1.0, 0.0);
        } else {
          float windFactor = clamp(uWindSpeed / 14.0, 0.08, 1.0);
          float depthDamp = clamp((h - 0.15) / 1.5, 0.0, 1.0);
          float sinW = sin(uWindDirRad);
          float cosW = cos(uWindDirRad);
          float phase1 = 0.66 * ((0.92 * cosW - 0.39 * sinW) * pos.x + (0.92 * sinW + 0.39 * cosW) * pos.z) - 2.54 * uTime;
          float phase2 = 1.21 * ((0.65 * cosW - 0.76 * sinW) * pos.x + (0.65 * sinW + 0.76 * cosW) * pos.z) - 3.44 * uTime + 1.3;
          float amp1 = 0.046 * windFactor * depthDamp;
          float amp2 = 0.022 * windFactor * depthDamp;
          float dy = amp1 * sin(phase1) + amp2 * sin(phase2);

          pos.y = zb + h + dy;
          float spd = length(st.yz) / max(h, 1e-3);
          vDepth = h;
          vSpeed = spd;
          vFoam = clamp(st.w, 0.0, 1.0);
          vFroude = spd / sqrt(9.81 * max(h, 1e-3));
          norm = normalize(vec3(-amp1 * 0.66 * cos(phase1), 1.0, -amp2 * 1.21 * cos(phase2)));
        }
      } else {
        vDepth = aDepth;
        vSpeed = aSpeed;
        vFoam = aFoam;
        vFroude = aFroude;
      }

      vec4 wp = modelMatrix * vec4(pos, 1.0);
      vWorldPos = wp.xyz;
      vNormal = normalize(mat3(modelMatrix) * norm);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;

  const fragmentShader = `
    precision highp float;

    uniform float uTime;
    uniform float uTurbidity;
    uniform float uWindSpeed;
    uniform float uWindDirRad;
    uniform float uEnableReflection;
    uniform float uEnableRefraction;
    uniform float uShowFoam;
    uniform float uHeatmapMode;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    varying float vDepth;
    varying float vSpeed;
    varying float vFoam;
    varying float vFroude;
    varying vec3 vWorldPos;
    varying vec3 vNormal;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    vec3 viridisLike(float t) {
      vec3 c0 = vec3(0.08, 0.25, 0.65);
      vec3 c1 = vec3(0.08, 0.72, 0.58);
      vec3 c2 = vec3(0.95, 0.82, 0.16);
      vec3 c3 = vec3(0.92, 0.22, 0.14);
      if (t < 0.33) return mix(c0, c1, t / 0.33);
      if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
      return mix(c2, c3, clamp((t - 0.66) / 0.34, 0.0, 1.0));
    }

    void main() {
      if (vDepth <= 0.015) discard;

      if (uHeatmapMode > 0.5) {
        float metric = uHeatmapMode < 1.5
          ? clamp(vDepth / 45.0, 0.0, 1.0)
          : clamp(vSpeed / 12.0, 0.0, 1.0);
        vec3 heat = viridisLike(metric);
        gl_FragColor = vec4(heat, 0.90);
        return;
      }

      vec2 flowDir = vec2(sin(uWindDirRad), cos(uWindDirRad));
      vec2 p1 = vWorldPos.xz * 0.28 + flowDir * (uTime * (0.25 + 0.05 * uWindSpeed));
      vec2 p2 = vWorldPos.xz * 0.62 - flowDir.yx * (uTime * 0.38);

      float n1 = vnoise(p1);
      float n2 = vnoise(p2);
      float rip = (n1 + n2) - 1.0;

      vec3 N = normalize(vNormal + vec3(rip * 0.08, 0.0, (n2 - 0.5) * 0.08));
      vec3 V = normalize(cameraPosition - vWorldPos);
      vec3 L = normalize(vec3(0.55, 0.78, 0.38));

      float clearAtten = 1.0 - exp(-vDepth * (0.14 + uTurbidity * 0.55));
      vec3 shallowBedColor = mix(vec3(0.16, 0.42, 0.38), vec3(0.40, 0.34, 0.25), uTurbidity);
      vec3 deepWaterColor = mix(vec3(0.02, 0.16, 0.24), vec3(0.22, 0.24, 0.18), uTurbidity * 0.85);
      vec3 waterAlbedo = mix(shallowBedColor, deepWaterColor, clearAtten);

      if (uEnableRefraction > 0.5) {
        float caustic = smoothstep(0.58, 0.92, n1 * 0.6 + n2 * 0.4) * exp(-vDepth * 0.22);
        waterAlbedo += vec3(0.08, 0.16, 0.15) * caustic;
      }

      float ndotv = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
      vec3 skyColor = mix(vec3(0.45, 0.65, 0.84), vec3(0.84, 0.92, 0.99), clamp(N.y, 0.0, 1.0));
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.35;

      vec3 color = waterAlbedo * (0.45 + 0.55 * max(dot(N, L), 0.0));
      if (uEnableReflection > 0.5) {
        color = mix(color, skyColor, fresnel * 0.85) + vec3(1.0, 0.97, 0.90) * spec;
      }

      float shoreFoam = exp(-vDepth * 1.45) * 0.55;
      float froudeFoam = smoothstep(0.55, 1.4, vFroude) * 0.75 + vFoam * 0.75;
      float foamTex = smoothstep(0.32, 0.76, n1 * 0.65 + n2 * 0.35);
      float foamAlpha = clamp((shoreFoam + froudeFoam) * foamTex * uShowFoam, 0.0, 0.92);
      color = mix(color, vec3(0.95, 0.97, 0.99), foamAlpha);

      float dist = length(cameraPosition - vWorldPos);
      float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

      float edgeAlpha = smoothstep(0.015, 0.24, vDepth);
      float alpha = clamp(mix(0.62, 0.97, clearAtten) + foamAlpha * 0.3, 0.0, 0.98) * edgeAlpha;
      gl_FragColor = vec4(color, alpha);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  return { material, uniforms };
}
