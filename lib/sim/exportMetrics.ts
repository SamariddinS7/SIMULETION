import { computeMissionMetrics } from './engine';
import type { SimulationState, WeatherPresetId } from './types';

export interface MissionExportSnapshot {
  exportedAtIso: string;
  scenarioId: string;
  scenarioName: string;
  weatherPreset: WeatherPresetId;
  phase: string;
  elapsedS: number;
  currentSpeedMps: number;
  windSpeedMps: number;
  turbidityPct: number;
  obstacleCount: number;
  floodWaterRiseM: number;
  damOutflowM3s: number;
  usvMode: string;
  usvPosition: { x: number; z: number };
  humanState: string;
  humanPosition: { x: number; z: number };
  metrics: ReturnType<typeof computeMissionMetrics>;
  replayFramesCount: number;
}

export function buildMissionExportSnapshot(
  sim: SimulationState,
  weatherPreset: WeatherPresetId,
  damOutflowM3s: number
): MissionExportSnapshot {
  return {
    exportedAtIso: new Date().toISOString(),
    scenarioId: sim.scenario.id,
    scenarioName: sim.scenario.name,
    weatherPreset,
    phase: sim.phase,
    elapsedS: Number(sim.timeS.toFixed(2)),
    currentSpeedMps: Number(sim.effectiveCurrentSpeedMps.toFixed(2)),
    windSpeedMps: Number(sim.config.windSpeedMps.toFixed(2)),
    turbidityPct: Math.round(sim.effectiveTurbidity * 100),
    obstacleCount: sim.scenario.obstacles.length,
    floodWaterRiseM: Number((sim.landslide.floodWaterRiseM ?? 0).toFixed(2)),
    damOutflowM3s: Number(damOutflowM3s.toFixed(1)),
    usvMode: sim.usv.mode,
    usvPosition: { x: Number(sim.usv.x.toFixed(2)), z: Number(sim.usv.z.toFixed(2)) },
    humanState: sim.human.behaviourState,
    humanPosition: { x: Number(sim.human.x.toFixed(2)), z: Number(sim.human.z.toFixed(2)) },
    metrics: computeMissionMetrics(sim),
    replayFramesCount: sim.replayFrames.length,
  };
}

export function formatMissionCsv(
  sim: SimulationState,
  weatherPreset: WeatherPresetId,
  damOutflowM3s: number
): string {
  const snap = buildMissionExportSnapshot(sim, weatherPreset, damOutflowM3s);
  const summaryLines = [
    'key,value',
    `exported_at,${snap.exportedAtIso}`,
    `scenario_id,${snap.scenarioId}`,
    `weather_preset,${snap.weatherPreset}`,
    `phase,${snap.phase}`,
    `elapsed_s,${snap.elapsedS}`,
    `current_speed_mps,${snap.currentSpeedMps}`,
    `wind_speed_mps,${snap.windSpeedMps}`,
    `turbidity_pct,${snap.turbidityPct}`,
    `obstacle_count,${snap.obstacleCount}`,
    `flood_water_rise_m,${snap.floodWaterRiseM}`,
    `dam_outflow_m3s,${snap.damOutflowM3s}`,
    `detection_precision_pct,${snap.metrics.detectionPrecisionPct}`,
    `track_continuity_pct,${snap.metrics.trackContinuityPct}`,
    `mean_geo_error_m,${snap.metrics.meanGeolocationErrorM}`,
    `usv_cross_track_error_m,${snap.metrics.usvCrossTrackErrorM}`,
    `usv_collision_count,${snap.metrics.usvCollisionCount}`,
    `drone_coverage_pct,${snap.metrics.droneSearchCoveragePct}`,
    `drone_battery_pct,${snap.metrics.droneBatteryRemainingPct}`,
    `stale_messages_rejected,${snap.metrics.staleMessagesRejected}`,
    `comms_fallback_count,${snap.metrics.commsFallbackCount}`,
  ];

  const frameHeader =
    'time_s,phase,usv_x,usv_z,usv_speed,usv_mode,human_x,human_z,human_state,geo_error_m,confidence';
  const frameLines = sim.replayFrames.map((f) =>
    [
      f.timeS.toFixed(2),
      f.phase,
      f.usvX.toFixed(2),
      f.usvZ.toFixed(2),
      f.usvSpeed.toFixed(2),
      f.usvMode,
      f.humanX.toFixed(2),
      f.humanZ.toFixed(2),
      f.humanState,
      f.geolocationErrorM !== null ? f.geolocationErrorM.toFixed(2) : '',
      f.confidence.toFixed(3),
    ].join(',')
  );

  return [...summaryLines, '', frameHeader, ...frameLines].join('\n');
}

function triggerFileDownload(filename: string, mimeType: string, content: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMissionMetricsCsv(
  sim: SimulationState,
  weatherPreset: WeatherPresetId,
  damOutflowM3s: number
): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const csv = formatMissionCsv(sim, weatherPreset, damOutflowM3s);
  triggerFileDownload(`hydrotwin-metrics-${sim.scenario.id}-${stamp}.csv`, 'text/csv;charset=utf-8', csv);
}

export function downloadMissionMetricsJson(
  sim: SimulationState,
  weatherPreset: WeatherPresetId,
  damOutflowM3s: number
): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const snap = buildMissionExportSnapshot(sim, weatherPreset, damOutflowM3s);
  triggerFileDownload(
    `hydrotwin-metrics-${sim.scenario.id}-${stamp}.json`,
    'application/json;charset=utf-8',
    JSON.stringify(snap, null, 2)
  );
}
