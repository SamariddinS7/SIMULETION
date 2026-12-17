/**
 * Typed Message Protocol for Off-Main-Thread SWE Worker Execution
 */

import { EnvironmentState, HydroPhysicsConfig, QualityTier } from '../physics/PhysicsConfig';
import { HydroSimulationSnapshot } from '../physics/WaterSimulation';
import { TelemetryTimeSeriesPoint } from '../physics/WaterMeasurements';

export type WorkerInboundMessage =
  | {
      type: 'INIT';
      config: Partial<HydroPhysicsConfig>;
      environment: Partial<EnvironmentState>;
      initialPoolElevationM: number;
      tributaryInflowM3s: number;
    }
  | {
      type: 'STEP';
      frameDtSeconds: number;
      includeFields: boolean;
    }
  | {
      type: 'SET_CONFIG';
      config: Partial<HydroPhysicsConfig>;
    }
  | {
      type: 'SET_ENVIRONMENT';
      environment: Partial<EnvironmentState>;
      tributaryInflowM3s?: number;
    }
  | {
      type: 'SET_GATE';
      gateId: string;
      targetPct: number;
      speedPctPerSec?: number;
      immediate?: boolean;
    }
  | {
      type: 'SET_ALL_GATES';
      targetPct: number;
      immediate?: boolean;
    }
  | {
      type: 'SYNC_ALL_PARAMS';
      config: Partial<HydroPhysicsConfig>;
      environment: Partial<EnvironmentState>;
      tributaryInflowM3s: number;
      gates: Array<{ id: string; targetOpeningPct: number; speedPctPerSec: number }>;
    }
  | {
      type: 'APPLY_SCENARIO';
      scenarioId: 'photo_match' | 'monsoon_flood' | 'evacuation' | 'dambreak_surge' | 'low_flow';
    }
  | {
      type: 'SET_QUALITY';
      tier: QualityTier;
    }
  | {
      type: 'RESET';
      initialPoolElevationM?: number;
    };

export type WorkerOutboundMessage =
  | {
      type: 'READY';
      snapshot: HydroSimulationSnapshot;
      nx: number;
      nz: number;
      zb: Float32Array;
      h: Float32Array;
      u: Float32Array;
      v: Float32Array;
      foam: Float32Array;
      solidMask: Uint8Array;
    }
  | {
      type: 'STEPPED';
      snapshot: HydroSimulationSnapshot;
      latestHistoryPoint?: TelemetryTimeSeriesPoint;
      nx: number;
      nz: number;
      h?: Float32Array;
      u?: Float32Array;
      v?: Float32Array;
      foam?: Float32Array;
    };
