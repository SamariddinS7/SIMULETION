/**
 * Terrain Bed, Solid Structure & Shoreline Obstacle Collision Resolution for Floating Bodies
 */

import { bilinearSampleField, worldToCellIndex } from '../physics/WaterGrid';
import { WaterFieldState } from '../physics/WaterState';

export function resolveBodyTerrainAndSolidCollision(
  state: WaterFieldState,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  bodyHalfHeightM: number
): { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean } {
  const { spec, zb, solidMask } = state;

  const clampedX = Math.max(spec.minX + 4, Math.min(spec.maxX - 4, x));
  const clampedZ = Math.max(spec.minZ + 4, Math.min(spec.maxZ - 4, z));
  let outX = clampedX;
  let outZ = clampedZ;
  let outVx = vx;
  let outVz = vz;

  if (Math.abs(outZ) < 14 && Math.abs(outX) < 88) {
    const pushOut = outZ < 0 ? -15.0 : 15.0;
    outZ = pushOut;
    outVz = -outVz * 0.25;
  }

  const idx = worldToCellIndex(spec, outX, outZ);
  if (solidMask[idx]) {
    outVz = -outVz * 0.3;
    outVx = -outVx * 0.3;
  }

  const bedY = bilinearSampleField(spec, zb, outX, outZ);
  const minY = bedY + bodyHalfHeightM;
  let outY = y;
  let outVy = vy;
  let grounded = false;

  if (outY <= minY) {
    outY = minY;
    grounded = true;
    if (outVy < 0) outVy = -outVy * 0.1;
    outVx *= 0.85;
    outVz *= 0.85;
  }

  return { x: outX, y: outY, z: outZ, vx: outVx, vy: outVy, vz: outVz, grounded };
}
