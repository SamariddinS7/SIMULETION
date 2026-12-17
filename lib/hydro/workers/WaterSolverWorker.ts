/**
 * Double-Precision Hydrodynamic Web Worker
 */

import { HydroWaterSimulation } from '../physics/WaterSimulation';
import { WorkerInboundMessage, WorkerOutboundMessage } from './WorkerProtocol';

let sim: HydroWaterSimulation | null = null;

function packFloat32Fields(s: HydroWaterSimulation) {
  const n = s.state.cellCount;
  const h = new Float32Array(n);
  const u = new Float32Array(n);
  const v = new Float32Array(n);
  const foam = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    h[i] = s.state.h[i];
    u[i] = s.state.u[i];
    v[i] = s.state.v[i];
    foam[i] = s.state.foam[i];
  }
  return { h, u, v, foam };
}

function sendReady(s: HydroWaterSimulation) {
  const snapshot = s.getSnapshot();
  snapshot.activeEngine = 'cpu-worker';
  const n = s.state.cellCount;
  const zb = new Float32Array(n);
  const solidMask = new Uint8Array(s.state.solidMask);
  for (let i = 0; i < n; i++) zb[i] = s.state.zb[i];
  const { h, u, v, foam } = packFloat32Fields(s);

  const msg: WorkerOutboundMessage = {
    type: 'READY',
    snapshot,
    nx: s.state.spec.nx,
    nz: s.state.spec.nz,
    zb,
    h,
    u,
    v,
    foam,
    solidMask,
  };
  (self as unknown as Worker).postMessage(msg, [
    zb.buffer,
    h.buffer,
    u.buffer,
    v.buffer,
    foam.buffer,
    solidMask.buffer,
  ]);
}

self.onmessage = (ev: MessageEvent<WorkerInboundMessage>) => {
  const data = ev.data;
  switch (data.type) {
    case 'INIT': {
      sim = new HydroWaterSimulation({
        config: data.config,
        environment: data.environment,
        initialPoolElevationM: data.initialPoolElevationM,
        tributaryInflowM3s: data.tributaryInflowM3s,
      });
      sim.setActiveEngine('cpu-worker');
      sendReady(sim);
      break;
    }
    case 'STEP': {
      if (!sim) return;
      sim.setActiveEngine('cpu-worker');
      const snapshot = sim.step(data.frameDtSeconds);
      snapshot.activeEngine = 'cpu-worker';
      const hist = sim.getHistory();
      const latestHistoryPoint = hist.length > 0 ? hist[hist.length - 1] : undefined;
      if (data.includeFields) {
        const { h, u, v, foam } = packFloat32Fields(sim);
        const msg: WorkerOutboundMessage = {
          type: 'STEPPED',
          snapshot,
          latestHistoryPoint,
          nx: sim.state.spec.nx,
          nz: sim.state.spec.nz,
          h,
          u,
          v,
          foam,
        };
        (self as unknown as Worker).postMessage(msg, [h.buffer, u.buffer, v.buffer, foam.buffer]);
      } else {
        const msg: WorkerOutboundMessage = {
          type: 'STEPPED',
          snapshot,
          latestHistoryPoint,
          nx: sim.state.spec.nx,
          nz: sim.state.spec.nz,
        };
        (self as unknown as Worker).postMessage(msg);
      }
      break;
    }
    case 'SET_CONFIG': {
      if (!sim) return;
      sim.updatePhysicsConfig(data.config);
      break;
    }
    case 'SET_ENVIRONMENT': {
      if (!sim) return;
      sim.updateEnvironment(data.environment);
      if (data.tributaryInflowM3s !== undefined) {
        sim.setTributaryInflow(data.tributaryInflowM3s);
      }
      break;
    }
    case 'SET_GATE': {
      if (!sim) return;
      sim.setGateOpeningTarget(data.gateId, data.targetPct, data.immediate);
      if (data.speedPctPerSec !== undefined) {
        sim.setGateSpeed(data.gateId, data.speedPctPerSec);
      }
      break;
    }
    case 'SET_ALL_GATES': {
      if (!sim) return;
      sim.setAllGatesOpeningTarget(data.targetPct, undefined, data.immediate);
      break;
    }
    case 'SYNC_ALL_PARAMS': {
      if (!sim) return;
      sim.updatePhysicsConfig(data.config);
      sim.updateEnvironment(data.environment);
      sim.setTributaryInflow(data.tributaryInflowM3s);
      for (const g of data.gates) {
        sim.setGateOpeningTarget(g.id, g.targetOpeningPct, false);
        sim.setGateSpeed(g.id, g.speedPctPerSec);
      }
      break;
    }
    case 'APPLY_SCENARIO': {
      if (!sim) return;
      sim.applyScenario(data.scenarioId);
      sendReady(sim);
      break;
    }
    case 'SET_QUALITY': {
      if (!sim) return;
      sim.rebuildGridForQuality(data.tier);
      sendReady(sim);
      break;
    }
    case 'RESET': {
      if (!sim) return;
      sim.reset(data.initialPoolElevationM);
      sendReady(sim);
      break;
    }
  }
};
