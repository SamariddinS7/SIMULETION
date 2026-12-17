import * as THREE from 'three';
import { createConcreteTextures, createRoadwayTexture } from './materials';
import { DamGeometryConfig, DEFAULT_DAM_GEOMETRY } from './physics';

export interface DamSystem {
  group: THREE.Group;
  radialGates: THREE.Group[];
  sluiceDoor: THREE.Mesh;
  setSpillwayGateOpening: (openPct: number) => void;
  setSpillwayGateBayOpening: (bayIndex: number, openPct: number) => void;
  setSluiceGateOpening: (openPct: number) => void;
  dispose: () => void;
}

/**
 * Builds the high-fidelity 3D Concrete Gravity Dam matching the reference photo:
 * - 4 massive piers with angled cap housings
 * - 3 radial tainter floodgate bays with steel truss frameworks
 * - Central low-level discharge sluice chute flanked by forward-projecting training walls
 * - Crest two-lane roadway with streetlights, concrete curbs, and railings
 * - Sloping downstream concrete glacis and canyon abutment wing walls
 */
export function buildConcreteDam(geom: DamGeometryConfig = DEFAULT_DAM_GEOMETRY): DamSystem {
  const group = new THREE.Group();
  group.name = 'ConcreteGravityDam';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Textures and PBR Materials
  const { map: concreteMap, roughnessMap: concreteRough, bumpMap: concreteBump } =
    createConcreteTextures();
  concreteMap.repeat.set(4, 4);
  concreteRough.repeat.set(4, 4);
  concreteBump.repeat.set(4, 4);

  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcccccc,
      map: concreteMap,
      roughnessMap: concreteRough,
      bumpMap: concreteBump,
      bumpScale: 0.8,
      roughness: 0.82,
      metalness: 0.05,
    })
  );

  const darkConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9a9ea4,
      map: concreteMap,
      roughnessMap: concreteRough,
      bumpMap: concreteBump,
      bumpScale: 0.6,
      roughness: 0.88,
      metalness: 0.06,
    })
  );

  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1f242d,
      roughness: 0.42,
      metalness: 0.86,
    })
  );

  const railingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd, // Light steel blue railing matching image
      roughness: 0.35,
      metalness: 0.75,
    })
  );

  const roadMap = createRoadwayTexture();
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadMap,
      roughness: 0.92,
      metalness: 0.04,
    })
  );

  const lampMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
    })
  );

  // Dam dimensions
  const crestY = geom.damHeightM; // 78 - 80m
  const baseBedY = 12.0; // Tailrace bedrock at downstream toe
  const damHeight = crestY - baseBedY; // ~66m
  const crestRoadWidth = 14.0;
  const crestLength = 170.0; // Spans 170m to deeply embed into canyon rock
  const halfLength = crestLength * 0.5;

  // 1. Left & Right Gravity Monolith Abutments (Flanking the Spillway)
  // Spillway width is ~52m wide (3 bays of 14m + 4 piers of ~3.2m).
  const spillwayWidth = 52.0;
  const halfSpillway = spillwayWidth * 0.5;
  const wingLength = halfLength - halfSpillway;

  // Left Abutment Monolith (-X)
  const leftWingGeo = trackGeo(new THREE.BoxGeometry(wingLength + 10.0, damHeight, 38.0));
  const leftWing = new THREE.Mesh(leftWingGeo, concreteMat);
  leftWing.position.set(-halfSpillway - wingLength * 0.5 - 5.0, baseBedY + damHeight * 0.5, -4.0);
  leftWing.castShadow = true;
  leftWing.receiveShadow = true;
  group.add(leftWing);

  // Left sloping downstream face
  const leftSlopeGeo = trackGeo(new THREE.BoxGeometry(wingLength + 10.0, damHeight * 0.95, 34.0));
  const leftSlope = new THREE.Mesh(leftSlopeGeo, darkConcreteMat);
  leftSlope.position.set(-halfSpillway - wingLength * 0.5 - 5.0, baseBedY + damHeight * 0.38, 11.0);
  leftSlope.rotation.x = -0.64; // Sloping downstream face
  leftSlope.castShadow = true;
  leftSlope.receiveShadow = true;
  group.add(leftSlope);

  // Right Abutment Monolith (+X)
  const rightWingGeo = trackGeo(new THREE.BoxGeometry(wingLength + 10.0, damHeight, 38.0));
  const rightWing = new THREE.Mesh(rightWingGeo, concreteMat);
  rightWing.position.set(halfSpillway + wingLength * 0.5 + 5.0, baseBedY + damHeight * 0.5, -4.0);
  rightWing.castShadow = true;
  rightWing.receiveShadow = true;
  group.add(rightWing);

  // Right sloping downstream face
  const rightSlopeGeo = trackGeo(new THREE.BoxGeometry(wingLength + 10.0, damHeight * 0.95, 34.0));
  const rightSlope = new THREE.Mesh(rightSlopeGeo, darkConcreteMat);
  rightSlope.position.set(halfSpillway + wingLength * 0.5 + 5.0, baseBedY + damHeight * 0.38, 11.0);
  rightSlope.rotation.x = -0.64;
  rightSlope.castShadow = true;
  rightSlope.receiveShadow = true;
  group.add(rightSlope);

  // 2. Central 4 Structural Piers dividing 3 Spillway Bays
  const bayWidth = 14.0;
  const pierWidth = 3.2;
  const pierPositionsX = [
    -1.5 * bayWidth - 1.5 * pierWidth, // Pier 1 (Far Left)
    -0.5 * bayWidth - 0.5 * pierWidth, // Pier 2 (Mid Left)
    0.5 * bayWidth + 0.5 * pierWidth,  // Pier 3 (Mid Right)
    1.5 * bayWidth + 1.5 * pierWidth,  // Pier 4 (Far Right)
  ];

  for (let p = 0; p < pierPositionsX.length; p++) {
    const px = pierPositionsX[p];
    const pierHeight = damHeight + 10.0; // Extends above roadway

    // Main pier vertical body
    const pierGeo = trackGeo(new THREE.BoxGeometry(pierWidth, pierHeight, 32.0));
    const pier = new THREE.Mesh(pierGeo, concreteMat);
    pier.position.set(px, baseBedY + pierHeight * 0.5, 0.0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);

    // Aerodynamic bullnose cutwater on upstream face
    const noseGeo = trackGeo(new THREE.CylinderGeometry(pierWidth * 0.5, pierWidth * 0.5, pierHeight, 16));
    const nose = new THREE.Mesh(noseGeo, concreteMat);
    nose.position.set(px, baseBedY + pierHeight * 0.5, -16.0);
    nose.castShadow = true;
    group.add(nose);

    // Downstream buttress rib tapering down the slope
    const ribGeo = trackGeo(new THREE.BoxGeometry(pierWidth * 0.85, damHeight * 0.8, 18.0));
    const rib = new THREE.Mesh(ribGeo, darkConcreteMat);
    rib.position.set(px, baseBedY + damHeight * 0.35, 18.0);
    rib.rotation.x = -0.58;
    rib.castShadow = true;
    rib.receiveShadow = true;
    group.add(rib);

    // Angled Pier Cap / Hoist Machinery Housing on Top (Exact match to reference photo!)
    const capGeo = trackGeo(new THREE.BoxGeometry(pierWidth * 1.15, 4.5, 9.0));
    const cap = new THREE.Mesh(capGeo, concreteMat);
    cap.position.set(px, crestY + 5.5, 0.5);
    cap.rotation.x = -0.15; // Sloped roof cap
    cap.castShadow = true;
    group.add(cap);
  }

  // 3. 3 Radial Tainter Floodgates in the 3 Bays
  const radialGates: THREE.Group[] = [];
  const bayCentersX = [
    -bayWidth - pierWidth, // Left Bay
    0.0,                   // Center Bay
    bayWidth + pierWidth,  // Right Bay
  ];

  for (let b = 0; b < 3; b++) {
    const bx = bayCentersX[b];
    const gateGroup = new THREE.Group();
    gateGroup.position.set(bx, geom.spillwayCrestM + 5.0, -1.0);

    // Curved steel skin plate
    const skinGeo = trackGeo(
      new THREE.CylinderGeometry(10.0, 10.0, bayWidth - 0.4, 20, 1, true, -0.45, 0.9)
    );
    const skin = new THREE.Mesh(skinGeo, steelMat);
    skin.rotation.z = Math.PI * 0.5;
    skin.rotation.y = -Math.PI * 0.5;
    skin.castShadow = true;
    gateGroup.add(skin);

    // Structural steel cross-bracing and truss frame
    for (const trussSide of [-1, 1]) {
      const armGeo = trackGeo(new THREE.BoxGeometry(9.0, 0.6, 0.6));
      const arm = new THREE.Mesh(armGeo, steelMat);
      arm.position.set(trussSide * (bayWidth * 0.5 - 0.6), -1.5, 4.5);
      arm.rotation.y = trussSide * 0.12;
      arm.rotation.z = -0.45;
      gateGroup.add(arm);
    }

    // Horizontal stiffener girder
    const girderGeo = trackGeo(new THREE.BoxGeometry(bayWidth - 0.8, 0.8, 0.8));
    const girder = new THREE.Mesh(girderGeo, steelMat);
    girder.position.set(0, 0, 0);
    gateGroup.add(girder);

    radialGates.push(gateGroup);
    group.add(gateGroup);
  }

  // 4. Central Low-Level Sluice Chute & Forward-Projecting Training Walls
  // Look at reference photo: In the center bay (bx = 0), there is a deep rectangular portal
  // at the base, framed by two tall concrete side walls that taper down into the tailrace!
  const sluiceElevation = 18.0; // Sluice portal at elevation y = 30m
  const sluiceWidth = 8.2;
  const sluiceHeight = 9.0;
  const trainingWallLen = 42.0;

  // Concrete headwall above the sluice portal (fills the space between the portal and the radial gate)
  const headwallHeight = damHeight - (sluiceElevation + sluiceHeight);
  const headwallGeo = trackGeo(new THREE.BoxGeometry(bayWidth - 0.4, headwallHeight, 18.0));
  const headwall = new THREE.Mesh(headwallGeo, darkConcreteMat);
  headwall.position.set(0.0, baseBedY + sluiceElevation + sluiceHeight + headwallHeight * 0.5, 9.0);
  headwall.rotation.x = -0.64;
  headwall.castShadow = true;
  headwall.receiveShadow = true;
  group.add(headwall);

  // Left & Right projecting chute training walls
  for (const side of [-1, 1]) {
    const wallX = side * (sluiceWidth * 0.5 + 1.8);
    // Trapezoidal training wall shape: 11m high at portal, tapering to 4.5m at toe
    const wallShape = new THREE.Shape();
    wallShape.moveTo(0, 0);
    wallShape.lineTo(0, sluiceHeight + 3.0);
    wallShape.lineTo(trainingWallLen, 4.5);
    wallShape.lineTo(trainingWallLen, 0);
    wallShape.closePath();

    const extrudeSettings = {
      steps: 1,
      depth: 3.2,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.35,
      bevelSegments: 2,
    };
    const wallGeo = trackGeo(new THREE.ExtrudeGeometry(wallShape, extrudeSettings));
    const wall = new THREE.Mesh(wallGeo, concreteMat);
    wall.position.set(wallX - (side > 0 ? 0 : 3.2), baseBedY + 2.0, 7.0);
    wall.rotation.y = Math.PI * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Sluice Chute Floor (Smooth concrete slab sloping down into tailrace)
  const chuteFloorGeo = trackGeo(new THREE.BoxGeometry(sluiceWidth + 2.0, 3.2, trainingWallLen));
  const chuteFloor = new THREE.Mesh(chuteFloorGeo, darkConcreteMat);
  chuteFloor.position.set(0.0, baseBedY + 3.0, 7.0 + trainingWallLen * 0.5);
  chuteFloor.rotation.x = 0.24; // Slopes downward into downstream river
  chuteFloor.receiveShadow = true;
  group.add(chuteFloor);

  // Sluice Gate Control Leaf inside the portal
  const sluiceDoorGeo = trackGeo(new THREE.BoxGeometry(sluiceWidth - 0.2, sluiceHeight, 1.4));
  const sluiceDoor = new THREE.Mesh(sluiceDoorGeo, steelMat);
  sluiceDoor.position.set(0.0, baseBedY + sluiceElevation + sluiceHeight * 0.5, 7.5);
  group.add(sluiceDoor);

  // Left & Right Spillway Sloping Chutes (Glacis under outer bays)
  for (const bSide of [-1, 1]) {
    const bayX = bSide * (bayWidth + pierWidth);
    const glacisGeo = trackGeo(new THREE.BoxGeometry(bayWidth - 0.4, damHeight * 0.75, 24.0));
    const glacis = new THREE.Mesh(glacisGeo, darkConcreteMat);
    glacis.position.set(bayX, baseBedY + damHeight * 0.36, 13.0);
    glacis.rotation.x = -0.58;
    glacis.receiveShadow = true;
    group.add(glacis);
  }

  // 5. Crest Highway Roadway Deck, Guardrails & Streetlights
  const roadSpan = crestLength * 1.05;
  const roadDeckGeo = trackGeo(new THREE.BoxGeometry(roadSpan, 2.8, crestRoadWidth));
  const roadDeck = new THREE.Mesh(roadDeckGeo, roadMat);
  roadDeck.position.set(0.0, crestY + 1.4, 0.0);
  roadDeck.castShadow = true;
  roadDeck.receiveShadow = true;
  group.add(roadDeck);

  // Roadway concrete curbs
  for (const rSide of [-1, 1]) {
    const curbGeo = trackGeo(new THREE.BoxGeometry(roadSpan, 1.2, 0.8));
    const curb = new THREE.Mesh(curbGeo, concreteMat);
    curb.position.set(0.0, crestY + 3.0, rSide * (crestRoadWidth * 0.5 - 0.4));
    group.add(curb);

    // Light-blue metal railings along both crest edges (matching reference photo!)
    const railGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.12, roadSpan, 8));
    const railTop = new THREE.Mesh(railGeo, railingMat);
    railTop.position.set(0.0, crestY + 4.2, rSide * (crestRoadWidth * 0.5 - 0.4));
    railTop.rotation.z = Math.PI * 0.5;
    group.add(railTop);

    const railMid = new THREE.Mesh(railGeo, railingMat);
    railMid.position.set(0.0, crestY + 3.6, rSide * (crestRoadWidth * 0.5 - 0.4));
    railMid.rotation.z = Math.PI * 0.5;
    group.add(railMid);

    // Vertical railing stanchions / posts
    const numPosts = 28;
    for (let p = 0; p < numPosts; p++) {
      const postX = -halfLength + (p / (numPosts - 1)) * crestLength;
      const postGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 1.4, 6));
      const post = new THREE.Mesh(postGeo, railingMat);
      post.position.set(postX, crestY + 3.7, rSide * (crestRoadWidth * 0.5 - 0.4));
      group.add(post);
    }
  }

  // Modern highway lampposts (slender poles with arched streetlight arms)
  const lampCount = 8;
  for (let li = 0; li < lampCount; li++) {
    const lx = -halfLength + 15.0 + (li / (lampCount - 1)) * (crestLength - 30.0);
    // Skip placing directly inside pier caps
    if (Math.abs(lx) < 2.0) continue;

    const poleGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.24, 6.5, 8));
    const pole = new THREE.Mesh(poleGeo, railingMat);
    pole.position.set(lx, crestY + 5.5, -crestRoadWidth * 0.5 + 0.6);
    group.add(pole);

    // Curved arm
    const armGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.15, 0.15));
    const arm = new THREE.Mesh(armGeo, railingMat);
    arm.position.set(lx, crestY + 8.8, -crestRoadWidth * 0.5 + 1.2);
    arm.rotation.x = 0.35;
    group.add(arm);

    // Glowing bulb
    const bulbGeo = trackGeo(new THREE.SphereGeometry(0.28, 8, 8));
    const bulb = new THREE.Mesh(bulbGeo, lampMat);
    bulb.position.set(lx, crestY + 8.6, -crestRoadWidth * 0.5 + 1.8);
    group.add(bulb);
  }

  return {
    group,
    radialGates,
    sluiceDoor,
    setSpillwayGateOpening: (openPct: number) => {
      const frac = Math.max(0, Math.min(1, openPct / 100.0));
      radialGates.forEach((g) => {
        g.rotation.x = frac * 0.55;
      });
    },
    setSpillwayGateBayOpening: (bayIndex: number, openPct: number) => {
      const gate = radialGates[bayIndex];
      if (!gate) return;
      const frac = Math.max(0, Math.min(1, openPct / 100.0));
      gate.rotation.x = frac * 0.55;
    },
    setSluiceGateOpening: (openPct: number) => {
      const frac = Math.max(0, Math.min(1, openPct / 100.0));
      // Slide sluice gate up vertically
      sluiceDoor.position.y = baseBedY + sluiceElevation + sluiceHeight * 0.5 + frac * (sluiceHeight * 0.85);
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
