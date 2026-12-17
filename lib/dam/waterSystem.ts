import * as THREE from 'three';
import { createWaterNormalMap } from './materials';

export interface DamWaterSystem {
  group: THREE.Group;
  reservoirMesh: THREE.Mesh;
  sluiceCascadeMesh: THREE.Mesh;
  downstreamRiverMesh: THREE.Mesh;
  mistPoints: THREE.Points;
  update: (
    elapsed: number,
    waterElevationM: number,
    sluiceDischargeM3s: number,
    sluiceVelocityMps: number,
    spillwayDischargeM3s: number,
    tributaryVelocityMps: number
  ) => void;
  dispose: () => void;
}

// 1. RESERVOIR WATER SHADERS
const RESERVOIR_VERTEX_SHADER = `
  uniform float time;
  uniform float waveScale;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vUv = uv;
    vec3 pos = position;
    
    // Gentle surface undulation
    float w1 = sin(pos.x * 0.08 + time * 1.4) * cos(pos.z * 0.06 + time * 1.1) * 0.22;
    float w2 = sin(pos.x * 0.18 - time * 2.0) * cos(pos.z * 0.14 + time * 1.7) * 0.10;
    pos.y += (w1 + w2) * waveScale;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const RESERVOIR_FRAGMENT_SHADER = `
  precision highp float;
  uniform float time;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  uniform sampler2D normalMap;
  uniform float tributarySpeed;
  uniform vec3 shallowColor;
  uniform vec3 deepColor;
  uniform vec3 fogColor;
  uniform float fogDensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  // Simple procedural hash and noise for foam
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // Multi-octave normal ripples
    vec2 uv1 = vWorldPos.xz * 0.08 + vec2(time * 0.03, time * 0.02);
    vec2 uv2 = vWorldPos.xz * 0.16 - vec2(time * 0.04, -time * 0.03);
    vec3 n1 = texture2D(normalMap, uv1).rgb * 2.0 - 1.0;
    vec3 n2 = texture2D(normalMap, uv2).rgb * 2.0 - 1.0;
    vec3 bumpNormal = normalize(vNormal + (n1 + n2) * 0.28);

    // Fresnel reflectance equation: R = R0 + (1 - R0) * (1 - cos(theta))^5
    float cosTheta = clamp(dot(viewDir, bumpNormal), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - cosTheta, 4.0);

    // Depth-based color absorption (distance from shore / depth factor)
    float shoreFactor = clamp(abs(vWorldPos.x) / 80.0, 0.0, 1.0);
    vec3 waterColor = mix(deepColor, shallowColor, pow(shoreFactor, 2.5) * 0.65);

    // Sun specular reflection (Blinn-Phong)
    vec3 halfVec = normalize(viewDir + sunDirection);
    float spec = pow(max(0.0, dot(bumpNormal, halfVec)), 85.0) * 1.8;
    vec3 specularColor = sunColor * spec;

    // Upstream mountain creek rapids turbulence (for z < -260)
    float creekDist = clamp((-vWorldPos.z - 260.0) / 120.0, 0.0, 1.0);
    float foamNoise = noise(vWorldPos.xz * 0.4 + vec2(0.0, time * tributarySpeed * 1.8));
    float rapidsFoam = smoothstep(0.42, 0.85, foamNoise) * creekDist;

    // Composite surface color
    vec3 skyReflection = vec3(0.55, 0.78, 0.96); // Alpine sky color
    vec3 finalColor = mix(waterColor, skyReflection, fresnel * 0.65);
    finalColor += specularColor;
    finalColor = mix(finalColor, vec3(0.96, 0.99, 1.0), rapidsFoam * 0.88);

    // Atmospheric distance fog
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
    finalColor = mix(finalColor, fogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(finalColor, 0.94);
  }
`;

// 2. SLUICE CHUTE CASCADE WATER SHADER
const CASCADE_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CASCADE_FRAGMENT_SHADER = `
  precision highp float;
  uniform float time;
  uniform float velocity;
  uniform float intensity;
  uniform vec3 fogColor;
  uniform float fogDensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    if (intensity < 0.01) discard;

    // High speed UV downward streaming
    float streamTime = time * (velocity * 0.12 + 2.5);
    vec2 uv = vec2(vUv.x * 8.0, vUv.y * 32.0 - streamTime);
    vec2 uvFine = vec2(vUv.x * 18.0 + time * 0.5, vUv.y * 54.0 - streamTime * 1.4);

    float n1 = noise(uv);
    float n2 = noise(uvFine);
    float streak = mix(n1, n2, 0.5);

    // Whitewater foam mixed with deep turquoise jet core
    vec3 coreColor = vec3(0.08, 0.58, 0.72);
    vec3 foamColor = vec3(0.96, 0.98, 1.0);

    float foamMask = smoothstep(0.28, 0.72, streak + vUv.y * 0.4);
    vec3 col = mix(coreColor, foamColor, clamp(foamMask, 0.0, 1.0));

    // Lateral edge feathering so it fits inside the training walls
    float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    float alpha = clamp(edge * (0.85 + 0.15 * foamMask) * intensity, 0.0, 0.98);

    // Fog
    float dist = length(cameraPosition - vWorldPos);
    float fog = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
    col = mix(col, fogColor, clamp(fog, 0.0, 1.0));

    gl_FragColor = vec4(col, alpha);
  }
`;

// 3. DOWNSTREAM RIVER WATER SHADER
const RIVER_FRAGMENT_SHADER = `
  precision highp float;
  uniform float time;
  uniform sampler2D normalMap;
  uniform float boilIntensity;
  uniform vec3 fogColor;
  uniform float fogDensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // Flow speed down the canyon (+Z)
    float flowTime = time * 0.8;
    vec2 uv = vWorldPos.xz * 0.12 + vec2(0.0, flowTime);
    vec3 n = texture2D(normalMap, uv).rgb * 2.0 - 1.0;

    // Plunge pool turbulent boiling zone near the chute outlet (z between 35 and 90)
    float distFromOutlet = length(vec2(vWorldPos.x, vWorldPos.z - 48.0));
    float boilZone = smoothstep(45.0, 8.0, distFromOutlet) * boilIntensity;
    
    // Foam streak patterns along downstream rapids
    float foamN = noise(vWorldPos.xz * 0.25 + vec2(time * 0.2, flowTime * 2.2));
    float foam = smoothstep(0.48, 0.82, foamN) * 0.65 + boilZone * 0.85;

    // River water colors matching photo: vivid cerulean with white churn
    vec3 riverBlue = vec3(0.06, 0.44, 0.58);
    vec3 whitewater = vec3(0.95, 0.98, 1.0);
    vec3 col = mix(riverBlue, whitewater, clamp(foam, 0.0, 0.98));

    // Specular highlight
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(viewDir, vec3(0.0, 1.0, 0.0))), 3.5);
    col += vec3(0.5, 0.7, 0.9) * fresnel * 0.35;

    // Fog
    float dist = length(cameraPosition - vWorldPos);
    float fog = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
    col = mix(col, fogColor, clamp(fog, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.96);
  }
`;

export function buildDamWaterSystem(
  horizonHex: number = 0x82a9cf,
  fogDensity: number = 0.0018
): DamWaterSystem {
  const group = new THREE.Group();
  group.name = 'DamWaterSystem';

  const normalMap = createWaterNormalMap();

  // 1. Reservoir Water Mesh (Upstream Lake)
  const resGeo = new THREE.PlaneGeometry(360.0, 460.0, 96, 96);
  resGeo.rotateX(-Math.PI * 0.5);

  const resMat = new THREE.ShaderMaterial({
    vertexShader: RESERVOIR_VERTEX_SHADER,
    fragmentShader: RESERVOIR_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      waveScale: { value: 1.0 },
      sunDirection: { value: new THREE.Vector3(0.6, 0.7, 0.4).normalize() },
      sunColor: { value: new THREE.Color(0xfff8e7) },
      normalMap: { value: normalMap },
      tributarySpeed: { value: 5.0 },
      shallowColor: { value: new THREE.Color(0x12c4d6) }, // glowing alpine turquoise
      deepColor: { value: new THREE.Color(0x0a6699) },    // rich alpine cyan-blue
      fogColor: { value: new THREE.Color(horizonHex) },
      fogDensity: { value: fogDensity },
    },
  });

  const reservoirMesh = new THREE.Mesh(resGeo, resMat);
  reservoirMesh.position.set(0.0, 68.0, -220.0); // Center at z = -220, spanning z [-10, -430]
  reservoirMesh.renderOrder = 2;
  group.add(reservoirMesh);

  // 2. High-Velocity Sluice Cascade Mesh (Exits central portal and drops to tailrace)
  const cascadeGeo = new THREE.PlaneGeometry(8.0, 52.0, 24, 32);
  // Curve down from sluice portal (y = 28.5, z = 7.5) down into river (y = 13.8, z = 48.0)
  const cPos = cascadeGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const uX = cPos.getX(i);
    const vY = cPos.getY(i);
    const t = 0.5 - vY / 52.0; // 0 at top portal, 1 at bottom plunge pool
    // Trajectory curves down following gravity: y = 28.5 down to 13.8
    const worldY = 28.5 - Math.pow(t, 1.25) * 14.7;
    const worldZ = 7.5 + t * 41.0;
    // Jet spreads laterally as it aerates and impacts tailrace
    cPos.setXYZ(i, uX * (1.0 + t * 0.7), worldY, worldZ);
  }
  cascadeGeo.computeVertexNormals();

  const cascadeMat = new THREE.ShaderMaterial({
    vertexShader: CASCADE_VERTEX_SHADER,
    fragmentShader: CASCADE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      time: { value: 0 },
      velocity: { value: 28.0 },
      intensity: { value: 1.0 },
      fogColor: { value: new THREE.Color(horizonHex) },
      fogDensity: { value: fogDensity },
    },
  });

  const sluiceCascadeMesh = new THREE.Mesh(cascadeGeo, cascadeMat);
  sluiceCascadeMesh.renderOrder = 4;
  group.add(sluiceCascadeMesh);

  // 3. Downstream River Mesh
  const riverGeo = new THREE.PlaneGeometry(120.0, 320.0, 48, 64);
  riverGeo.rotateX(-Math.PI * 0.5);

  const riverMat = new THREE.ShaderMaterial({
    vertexShader: CASCADE_VERTEX_SHADER,
    fragmentShader: RIVER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      normalMap: { value: normalMap },
      boilIntensity: { value: 1.0 },
      fogColor: { value: new THREE.Color(horizonHex) },
      fogDensity: { value: fogDensity },
    },
  });

  const downstreamRiverMesh = new THREE.Mesh(riverGeo, riverMat);
  downstreamRiverMesh.position.set(0.0, 13.8, 195.0); // Spans z [35, 355]
  downstreamRiverMesh.renderOrder = 2;
  group.add(downstreamRiverMesh);

  // 4. Mist & Spray Particle System at Plunge Pool Base
  const particleCount = 280;
  const mistGeo = new THREE.BufferGeometry();
  const mistPositions = new Float32Array(particleCount * 3);
  const mistVelocities = new Float32Array(particleCount * 3);
  const mistLifes = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    mistPositions[i * 3] = (Math.random() - 0.5) * 12.0;
    mistPositions[i * 3 + 1] = 13.5 + Math.random() * 4.0;
    mistPositions[i * 3 + 2] = 42.0 + Math.random() * 14.0;

    mistVelocities[i * 3] = (Math.random() - 0.5) * 3.5;
    mistVelocities[i * 3 + 1] = 3.0 + Math.random() * 6.5; // Upward spray
    mistVelocities[i * 3 + 2] = 2.0 + Math.random() * 4.0; // Forward downstream drift
    mistLifes[i] = Math.random();
  }

  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));

  const mistMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 4.8,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.renderOrder = 5;
  group.add(mistPoints);

  return {
    group,
    reservoirMesh,
    sluiceCascadeMesh,
    downstreamRiverMesh,
    mistPoints,
    update: (
      elapsed: number,
      waterElevationM: number,
      sluiceDischargeM3s: number,
      sluiceVelocityMps: number,
      spillwayDischargeM3s: number,
      tributaryVelocityMps: number
    ) => {
      // 1. Dynamically elevate the reservoir water mesh to match physics simulation!
      reservoirMesh.position.y = waterElevationM;

      // Update shader uniforms
      resMat.uniforms.time.value = elapsed;
      resMat.uniforms.tributarySpeed.value = tributaryVelocityMps;

      // Sluice chute intensity and speed
      const cascadeIntensity = Math.min(1.0, sluiceDischargeM3s / 180.0);
      sluiceCascadeMesh.visible = cascadeIntensity > 0.02;
      cascadeMat.uniforms.time.value = elapsed;
      cascadeMat.uniforms.velocity.value = sluiceVelocityMps;
      cascadeMat.uniforms.intensity.value = cascadeIntensity;

      // Downstream river boil intensity
      riverMat.uniforms.time.value = elapsed;
      riverMat.uniforms.boilIntensity.value = Math.min(
        1.2,
        (sluiceDischargeM3s + spillwayDischargeM3s) / 220.0
      );

      // Animate mist particles
      const posAttr = mistGeo.attributes.position as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const totalFlow = sluiceDischargeM3s + spillwayDischargeM3s;
      const activeSpray = totalFlow > 10.0;
      mistPoints.visible = activeSpray;

      if (activeSpray) {
        mistMat.opacity = Math.min(0.55, 0.15 + (totalFlow / 800.0) * 0.4);
        for (let i = 0; i < particleCount; i++) {
          mistLifes[i] += 0.025;
          if (mistLifes[i] > 1.0) {
            mistLifes[i] = 0.0;
            posArr[i * 3] = (Math.random() - 0.5) * 10.0;
            posArr[i * 3 + 1] = 14.0 + Math.random() * 2.0;
            posArr[i * 3 + 2] = 42.0 + Math.random() * 8.0;
          } else {
            posArr[i * 3] += mistVelocities[i * 3] * 0.035;
            posArr[i * 3 + 1] += mistVelocities[i * 3 + 1] * 0.035;
            posArr[i * 3 + 2] += mistVelocities[i * 3 + 2] * 0.035;
          }
        }
        posAttr.needsUpdate = true;
      }
    },
    dispose: () => {
      resGeo.dispose();
      resMat.dispose();
      cascadeGeo.dispose();
      cascadeMat.dispose();
      riverGeo.dispose();
      riverMat.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      normalMap.dispose();
    },
  };
}
