/**
 * Recast / DetourTileCache-inspired tiled NavMesh invalidation & crowd avoidance manager.
 * Tracks 64x64m spatial navigation tiles, marks dirty tiles on Voxel/Explosion deformation,
 * budgets asynchronous tile rebuilds per frame, and computes aggregate crowd flow metrics.
 */
import { PedestrianNpcState } from './worldLife';

export interface NavTileState {
  tx: number;
  tz: number;
  dirty: boolean;
  revision: number;
  blockedScore: number;
}

export interface NavCrowdMetrics {
  tileSizeM: number;
  totalTilesTracked: number;
  dirtyTilesPending: number;
  rebuiltTilesTotal: number;
  activeAgents: number;
  evacuatingAgents: number;
  avgSpeedMps: number;
}

export interface NavCrowdSystem {
  tileSizeM: number;
  tiles: Map<string, NavTileState>;
  rebuiltTilesTotal: number;
  invalidateRegion: (worldX: number, worldZ: number, radiusM: number, addedCost?: number) => number;
  stepTileCache: (maxRebuildsPerFrame?: number) => number;
  computeMetrics: (pedestrians: PedestrianNpcState[]) => NavCrowdMetrics;
}

function tileKey(tx: number, tz: number): string {
  return `${tx}:${tz}`;
}

export function createNavCrowdSystem(tileSizeM = 64): NavCrowdSystem {
  const tiles = new Map<string, NavTileState>();
  let rebuiltTilesTotal = 0;

  const ensureTile = (tx: number, tz: number): NavTileState => {
    const key = tileKey(tx, tz);
    let t = tiles.get(key);
    if (!t) {
      t = { tx, tz, dirty: false, revision: 1, blockedScore: 0 };
      tiles.set(key, t);
    }
    return t;
  };

  return {
    tileSizeM,
    tiles,
    get rebuiltTilesTotal() {
      return rebuiltTilesTotal;
    },
    invalidateRegion: (worldX: number, worldZ: number, radiusM: number, addedCost = 0.25) => {
      const tx0 = Math.floor((worldX - radiusM) / tileSizeM);
      const tx1 = Math.floor((worldX + radiusM) / tileSizeM);
      const tz0 = Math.floor((worldZ - radiusM) / tileSizeM);
      const tz1 = Math.floor((worldZ + radiusM) / tileSizeM);
      let marked = 0;
      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const tile = ensureTile(tx, tz);
          tile.dirty = true;
          tile.blockedScore = Math.min(1, tile.blockedScore + addedCost);
          marked++;
        }
      }
      return marked;
    },
    stepTileCache: (maxRebuildsPerFrame = 2) => {
      let rebuilt = 0;
      for (const tile of tiles.values()) {
        if (!tile.dirty) continue;
        tile.dirty = false;
        tile.revision++;
        rebuilt++;
        rebuiltTilesTotal++;
        if (rebuilt >= maxRebuildsPerFrame) break;
      }
      return rebuilt;
    },
    computeMetrics: (pedestrians: PedestrianNpcState[]): NavCrowdMetrics => {
      let evac = 0;
      let speedSum = 0;
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        speedSum += p.speedMps;
        if (p.evacuating) evac++;
      }
      let dirtyCount = 0;
      for (const tile of tiles.values()) {
        if (tile.dirty) dirtyCount++;
      }
      return {
        tileSizeM,
        totalTilesTracked: tiles.size,
        dirtyTilesPending: dirtyCount,
        rebuiltTilesTotal,
        activeAgents: pedestrians.length,
        evacuatingAgents: evac,
        avgSpeedMps: pedestrians.length > 0 ? Math.round((speedSum / pedestrians.length) * 100) / 100 : 0,
      };
    },
  };
}
