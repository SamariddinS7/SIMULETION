import type { HydrologicalScenarioId } from '../dam/physics';

export type ScenarioId =
  | 'river_flood'
  | 'urban_flood'
  | 'mountain_flash'
  | 'dam_reservoir'
  | 'coastal_island_surge';
export type { HydrologicalScenarioId };

export type HumanBehaviourState =
  | 'swimming'
  | 'distress'
  | 'fatigue'
  | 'passive_floating'
  | 'partial_submersion'
  | 'submerged'
  | 'rescue_interaction'
  | 'rescued';

export type DistressPriorityLabel =
  | 'active_swimming'
  | 'possible_distress'
  | 'high_priority_review'
  | 'uncertain'
  | 'no_target';

export type MissionPhase =
  | 'standby'
  | 'aerial_search'
  | 'target_acquired'
  | 'usv_dispatched'
  | 'rescue_approach'
  | 'rescue_complete'
  | 'safe_fallback';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Obstacle {
  id: string;
  label: string;
  kind: 'pier' | 'debris' | 'building' | 'rock';
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface GeoCoord {
  lat: number;
  lng: number;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  region: string;
  hazardType: string;
  fidelityLevel: 'L0-Visual' | 'L1-Analytical';
  originGeo: GeoCoord;
  crs: string;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  macroBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  maxPeakElevationM: number;
  riverHalfWidth: number;
  channelSlope: number;
  baseCurrentMps: number;
  baseWaveAmplitudeM: number;
  waterColorHex: string;
  terrainColorHex: string;
  droneStart: Vec3;
  usvStart: { x: number; z: number; headingRad: number };
  humanStart: { x: number; z: number };
  obstacles: Obstacle[];
  searchWaypoints: Vec2[];
  summary: string;
}

export interface MissionConfig {
  scenarioId: ScenarioId;
  seed: number;
  currentSpeedMps: number;
  windSpeedMps: number;
  waterTurbidity: number; // 0..1
  sunGlare: number; // 0..1
  fatigueRate: number; // multiplier 0.5..2.0
  initialSwimmerCapacity: number; // 0..1
  commsDropEnabled: boolean;
  rangeSensorAvailable: boolean;
  droneSearchAltitudeM: number;
  usvMaxSpeedMps: number;
  safetyMarginM: number;
  personPresent: boolean;
  obstacleCount?: number;
  humanSpawnZone?: 'sar_center' | 'upstream_gorge' | 'lower_valley' | 'delta_coast' | 'open_sea';
  customHumanStart?: Vec2;
}

export interface DroneState {
  id: string;
  position: Vec3;
  velocity: Vec3;
  headingRad: number;
  pitchRad: number;
  rollRad: number;
  gimbalPitchRad: number;
  gimbalYawRad: number;
  fovDeg: number;
  batteryPct: number;
  powerDrawW: number;
  waypointIndex: number;
  mode: 'standby' | 'search_pattern' | 'track_orbit' | 'rth_hold';
  commsOk: boolean;
  rotorPhase: number;
  trail: Vec2[];
}

export interface UsvState {
  id: string;
  x: number;
  z: number;
  headingRad: number;
  speedMps: number;
  angularVelRad: number;
  throttle: number; // 0..1
  rudderRad: number;
  batteryPct: number;
  powerDrawW: number;
  mode: 'standby' | 'transit' | 'obstacle_avoid' | 'rescue_hold' | 'safe_fallback';
  plannedPath: Vec2[];
  trail: Vec2[];
  collisionCount: number;
  crossTrackErrorM: number;
  minObstacleClearanceM: number;
  targetReportRejectedReason: string | null;
}

export interface HumanAgentState {
  id: string;
  present: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  behaviourState: HumanBehaviourState;
  fatigue: number; // 0..1
  swimmingCapacity: number; // 0..1
  buoyancyOffset: number;
  timeInWaterS: number;
  visibility: number; // 0..1
  submersionTimerS: number;
  strokePhase: number;
}

export interface TargetReportMessage {
  schema_version: '1.0.0';
  message_id: string;
  timestamp_s: number;
  valid_until_s: number;
  stale: boolean;
  target_id: string | null;
  local_xy: Vec2 | null;
  geo_lat_lng: GeoCoord | null;
  crs: string;
  uncertainty_radius_m: number | null;
  confidence: number;
  behaviour_label: DistressPriorityLabel;
  source_asset_id: string;
  observation_ref: string;
  range_available: boolean;
}

export interface PerceptionState {
  inFov: boolean;
  occluded: boolean;
  rawDetectionScore: number;
  trackId: string | null;
  trackFrames: number;
  trackContinuityPct: number;
  identitySwitches: number;
  behaviourLabel: DistressPriorityLabel;
  confidence: number;
  lastSeenS: number | null;
  estimatedPos: Vec2 | null;
  uncertaintyRadiusM: number | null;
  geolocationErrorM: number | null;
  withinUncertaintyCircle: boolean | null;
  footprintCorners: Vec2[];
  evidenceWindow: number[]; // recent detection confidences
}

export interface MissionEvent {
  id: string;
  timeS: number;
  actor: 'SYSTEM' | 'DRONE' | 'AI_VISION' | 'GEOLOC' | 'COORDINATOR' | 'USV' | 'HUMAN';
  severity: 'info' | 'warning' | 'alert' | 'success';
  title: string;
  detail: string;
}

export interface ReplayFrame {
  timeS: number;
  phase: MissionPhase;
  dronePos: Vec3;
  droneHeading: number;
  droneBattery: number;
  dronePowerDrawW: number;
  droneGimbalPitchRad: number;
  droneGimbalYawRad: number;
  droneMode: DroneState['mode'];
  droneCommsOk: boolean;
  usvX: number;
  usvZ: number;
  usvHeading: number;
  usvSpeed: number;
  usvBattery: number;
  usvPowerDrawW: number;
  usvThrottle: number;
  usvRudderRad: number;
  usvClearanceM: number;
  usvMode: UsvState['mode'];
  usvPath: Vec2[];
  humanX: number;
  humanY: number;
  humanZ: number;
  humanState: HumanBehaviourState;
  humanFatigue: number;
  estimatedPos: Vec2 | null;
  uncertaintyRadiusM: number | null;
  geolocationErrorM: number | null;
  confidence: number;
  behaviourLabel: DistressPriorityLabel;
  footprintCorners: Vec2[];
}

export type DetectorTone = 'nominal' | 'caution' | 'critical';

export interface SituationDetectorItem {
  id: string;
  label: string;
  statusText: string;
  detail: string;
  tone: DetectorTone;
}

export interface MissionMetrics {
  elapsedS: number;
  detectionPrecisionPct: number;
  trackContinuityPct: number;
  identitySwitches: number;
  meanGeolocationErrorM: number;
  uncertaintyCoveragePct: number;
  usvCrossTrackErrorM: number;
  usvCollisionCount: number;
  droneSearchCoveragePct: number;
  droneBatteryRemainingPct: number;
  staleMessagesRejected: number;
  commsFallbackCount: number;
}

export interface LandslideState {
  active: boolean;
  phase: 'dormant' | 'sliding' | 'impact_surge' | 'settled';
  progress: number;
  elapsedS: number;
  origin: Vec3;
  impactPoint: Vec2;
  surgeWaveX: number | null;
  surgeIntensity: number;
  damOvertopIntensity: number;
  floodWaterRiseM: number;
  debrisDeposited: boolean;
}

export interface SimulationState {
  config: MissionConfig;
  scenario: ScenarioDefinition;
  timeS: number;
  rngState: number;
  running: boolean;
  phase: MissionPhase;
  drone: DroneState;
  usv: UsvState;
  reservoirUsv: UsvState;
  human: HumanAgentState;
  perception: PerceptionState;
  latestReport: TargetReportMessage | null;
  events: MissionEvent[];
  replayFrames: ReplayFrame[];
  geoErrorSamples: number[];
  geoCoveredSamples: number;
  detectionTruePositives: number;
  detectionFalsePositives: number;
  detectionAttempts: number;
  visitedGridCells: Record<string, boolean>;
  staleMessagesRejected: number;
  commsFallbackCount: number;
  commsOutageRemainingS: number;
  commsTriggeredOnce: boolean;
  operatorReviewed: boolean;
  landslide: LandslideState;
  hydrologicalMode: HydrologicalScenarioId;
  reservoirWaveAmplitudeM: number;
  effectiveCurrentSpeedMps: number;
  effectiveTurbidity: number;
}

export interface VerificationCaseResult {
  id: string;
  name: string;
  criterion: string;
  measuredOutput: string;
  passed: boolean;
  limitationNote: string;
}
