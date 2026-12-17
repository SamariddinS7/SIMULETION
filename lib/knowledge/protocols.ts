export interface ProtocolRecord {
  id: string;
  title: string;
  category: 'Hydrology' | 'Perception' | 'Robotics' | 'Human Behavior' | 'Safety & Governance';
  summary: string;
  guidance: string;
  dossierSection: string;
}

export const PROTOCOL_CORPUS: ProtocolRecord[] = [
  {
    id: 'proto-geo-01',
    title: 'Camera-Geometry Target Geolocation & Range Uncertainty',
    category: 'Perception',
    summary:
      'Drone GPS reflects the aerial vehicle position, never the victim position. Estimates require altitude, gimbal pitch/yaw, intrinsics, and range/surface intersection.',
    guidance:
      'When rangefinder measurements are unavailable, widen the uncertainty radius (R95) substantially or report a bearing sector rather than inventing false precision.',
    dossierSection: 'Section 8.3',
  },
  {
    id: 'proto-com-01',
    title: 'Stale Target Message Rejection & Comms Loss Station-Keeping',
    category: 'Robotics',
    summary:
      'Every TargetReport message carries a schema version, timestamp, CRS, and valid_until TTL. USV must reject expired reports.',
    guidance:
      'If communications drop or target updates become stale beyond valid_until_s, transition USV immediately into safe_fallback station-keeping against local current.',
    dossierSection: 'Section 9.3 / 13.2',
  },
  {
    id: 'proto-hum-01',
    title: 'Cautious Distress Priority Assessment Over Temporal Windows',
    category: 'Human Behavior',
    summary:
      'Single-frame bounding boxes cannot distinguish ordinary swimming from distress. Behaviour classification must evaluate a multi-frame evidence window.',
    guidance:
      'Output cautious labels such as possible_distress, high_priority_review, or uncertain; maintain human-in-the-loop review and never claim clinical drowning certainty.',
    dossierSection: 'Section 7 & 8.2',
  },
  {
    id: 'proto-hyd-01',
    title: 'Uzbekistan Inland River & Flash Flood Operating Scope',
    category: 'Hydrology',
    summary:
      'Uzbekistan is landlocked; primary hazards are river flooding, urban canal overflow, dam-related releases, and mountain mudflow/flash floods—never oceanic tsunami.',
    guidance:
      'Model parabolic channel flow, obstacle wake turbulence, and riverbank boundaries separately from coastal wave/tide assumptions.',
    dossierSection: 'Section 3.1 & 10',
  },
  {
    id: 'proto-usv-01',
    title: 'Current-Compensated Obstacle Avoidance & Safety Margins',
    category: 'Robotics',
    summary:
      'USV transit must combine waypoint planning around bridge piers and debris rafts with active drift compensation for downstream current velocity.',
    guidance:
      'Maintain configurable safetyMarginM clearance from obstacle hulls and log cross-track error and collision count across repeatable seeded runs.',
    dossierSection: 'Section 9.1',
  },
  {
    id: 'proto-saf-01',
    title: 'Simulation-Only Boundaries & Reproducibility Governance',
    category: 'Safety & Governance',
    summary:
      'Digital twin detections, coordinates, and flood fields are simulation outputs for research and demonstration—not certified operational emergency control.',
    guidance:
      'Record random seed, software/model stack versions, ground-truth error metrics, and negative/failure cases transparently for technical review.',
    dossierSection: 'Section 13.3 & 14',
  },
];

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}
