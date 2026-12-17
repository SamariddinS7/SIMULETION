/**
 * 3D Canyon Viewport Meshes for the FSI-Coupled USV Boat & Human Swimmer
 */

import * as THREE from 'three';
import { HydroBoatState } from './BoatWaterInteraction';
import { HydroHumanState } from './HumanWaterInteraction';

export class CanyonFsiActorsMesh {
  readonly group = new THREE.Group();
  private boatGroup = new THREE.Group();
  private humanGroup = new THREE.Group();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'CanyonFsiActors';
    this.buildBoatMesh();
    this.buildHumanMesh();
    this.group.add(this.boatGroup, this.humanGroup);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildBoatMesh(): void {
    const hullMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.2 })
    );
    const cabinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.4 })
    );
    const hull = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.65, 0.75, 4.2)), hullMat);
    hull.castShadow = true;
    const bow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.85, 1.3, 4)), hullMat);
    bow.rotation.x = Math.PI * 0.5;
    bow.rotation.y = Math.PI * 0.25;
    bow.position.set(0, 0.05, 2.5);
    const mast = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.7, 0.55, 1.1)), cabinMat);
    mast.position.set(0, 0.6, -0.3);
    this.boatGroup.add(hull, bow, mast);
  }

  private buildHumanMesh(): void {
    const vestMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.55 })
    );
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.65 })
    );
    const torso = new THREE.Mesh(this.trackGeo(new THREE.CapsuleGeometry(0.24, 0.55, 6, 10)), vestMat);
    const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.16, 10, 10)), skinMat);
    head.position.set(0, 0.55, 0);
    this.humanGroup.add(torso, head);
  }

  update(boat: HydroBoatState, human: HydroHumanState): void {
    this.boatGroup.position.set(boat.x, boat.y, boat.z);
    this.boatGroup.rotation.set(boat.pitchRad, boat.headingRad, boat.rollRad);

    this.humanGroup.position.set(human.x, human.y, human.z);
    this.humanGroup.rotation.set(0.25, human.headingRad, 0);
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
