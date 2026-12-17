import { generateTerrainData } from './generator';
import { TerrainParams } from './types';

export interface WorkerRequest {
  requestId: number;
  params: TerrainParams;
}

export interface WorkerResponse {
  requestId: number;
  data: ReturnType<typeof generateTerrainData>;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { requestId, params } = event.data;
  const data = generateTerrainData(params);

  // Zero-copy transfer of typed Float32Arrays back to main thread
  const transferables: Transferable[] = [
    data.elevations.buffer,
    data.slopesDeg.buffer,
    data.flowAccum.buffer,
    data.glacierMask.buffer,
  ];

  const response: WorkerResponse = { requestId, data };
  (self as unknown as Worker).postMessage(response, transferables);
};
