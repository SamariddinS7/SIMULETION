import {
  DetectorTone,
  MissionConfig,
  PerceptionState,
  ReplayFrame,
  SimulationState,
  SituationDetectorItem,
} from './types';

export function overallDetectorTone(items: SituationDetectorItem[]): DetectorTone {
  if (items.some((i) => i.tone === 'critical')) return 'critical';
  if (items.some((i) => i.tone === 'caution')) return 'caution';
  return 'nominal';
}

export function evaluateDroneDetectors(
  sim: SimulationState,
  replayFrame: ReplayFrame | null
): SituationDetectorItem[] {
  const battery = replayFrame ? replayFrame.droneBattery : sim.drone.batteryPct;
  const commsOk = replayFrame ? replayFrame.droneCommsOk : sim.drone.commsOk;
  const mode = replayFrame ? replayFrame.droneMode : sim.drone.mode;
  const unc = replayFrame
    ? replayFrame.uncertaintyRadiusM
    : sim.perception.uncertaintyRadiusM;
  const conf = replayFrame ? replayFrame.confidence : sim.perception.confidence;
  const hasLock = replayFrame
    ? Boolean(replayFrame.estimatedPos)
    : Boolean(sim.perception.trackId && sim.perception.estimatedPos);
  const cfg: MissionConfig = sim.config;

  const commsTone: DetectorTone = commsOk ? 'nominal' : 'critical';
  const batteryTone: DetectorTone =
    battery < 25 ? 'critical' : battery < 55 ? 'caution' : 'nominal';

  let lockTone: DetectorTone = 'caution';
  let lockStatus = 'Qidiruvda';
  let lockDetail = 'Qutqaruv sektori skanerlanmoqda';
  if (mode === 'rth_hold') {
    lockTone = 'critical';
    lockStatus = 'RTH Himoya';
    lockDetail = 'Kam quvvat sababli bazaga qaytish';
  } else if (hasLock && conf >= 0.72) {
    lockTone = 'nominal';
    lockStatus = 'Nishon Ushlangan';
    lockDetail = `Ishonchlilik ${Math.round(conf * 100)}%`;
  } else if (hasLock) {
    lockTone = 'caution';
    lockStatus = 'Kuchsiz Signal';
    lockDetail = `Tuman/porlash ta’siri (${Math.round(conf * 100)}%)`;
  }

  const envTone: DetectorTone =
    cfg.windSpeedMps > 8.5 || cfg.sunGlare > 0.75 || sim.landslide.active
      ? 'critical'
      : cfg.windSpeedMps > 5.0 || cfg.sunGlare > 0.45 || sim.effectiveTurbidity > 0.6
        ? 'caution'
        : 'nominal';

  const sensorTone: DetectorTone =
    !cfg.rangeSensorAvailable || (unc !== null && unc > 4.0)
      ? 'caution'
      : 'nominal';

  return [
    {
      id: 'drone-comms',
      label: 'Aloqa kanali',
      statusText: commsOk ? 'Barqaror' : 'Uzilgan',
      detail: commsOk ? 'USV ga koordinata uzatilmoqda' : 'Radio kanal vaqtincha uzildi',
      tone: commsTone,
    },
    {
      id: 'drone-battery',
      label: 'Quvvat zaxirasi',
      statusText: `${battery.toFixed(1)}%`,
      detail:
        batteryTone === 'critical'
          ? 'Kritik daraja (<25%)'
          : batteryTone === 'caution'
            ? 'O‘rtacha sarf'
            : 'Parvoz uchun yetarli',
      tone: batteryTone,
    },
    {
      id: 'drone-lock',
      label: 'Optik/Termal detektor',
      statusText: lockStatus,
      detail: lockDetail,
      tone: lockTone,
    },
    {
      id: 'drone-wind',
      label: sim.landslide.active ? "Ko'chki va ko'rinish" : 'Shamol va ko‘rinish',
      statusText: sim.landslide.active ? "Ko'chki xavfi!" : `${cfg.windSpeedMps.toFixed(1)} m/s`,
      detail: `Porlash ${Math.round(cfg.sunGlare * 100)}% · loyqalik ${Math.round(sim.effectiveTurbidity * 100)}%`,
      tone: envTone,
    },
    {
      id: 'drone-geo',
      label: 'Lidar / Geolokatsiya',
      statusText: unc !== null ? `±${unc.toFixed(1)} m` : 'Kutilmoqda',
      detail: cfg.rangeSensorAvailable
        ? 'Lazer balandlik o‘lchagich faol'
        : 'Range sensor o‘chirilgan (taxminiy)',
      tone: sensorTone,
    },
  ];
}

export function evaluateUsvDetectors(
  sim: SimulationState,
  replayFrame: ReplayFrame | null
): SituationDetectorItem[] {
  const battery = replayFrame ? replayFrame.usvBattery : sim.usv.batteryPct;
  const mode = replayFrame ? replayFrame.usvMode : sim.usv.mode;
  const clearance = replayFrame
    ? replayFrame.usvClearanceM
    : sim.usv.minObstacleClearanceM;
  const commsOk = replayFrame ? replayFrame.droneCommsOk : sim.drone.commsOk;
  const speed = replayFrame ? replayFrame.usvSpeed : sim.usv.speedMps;
  const xte = sim.usv.crossTrackErrorM;
  const collisions = sim.usv.collisionCount;
  const cfg = sim.config;
  const effCurrent = sim.effectiveCurrentSpeedMps;

  const commsTone: DetectorTone =
    !commsOk || mode === 'safe_fallback'
      ? 'critical'
      : sim.usv.targetReportRejectedReason
        ? 'caution'
        : 'nominal';

  const clearanceTone: DetectorTone =
    collisions > 0 || clearance < 1.4
      ? 'critical'
      : mode === 'obstacle_avoid' || clearance < cfg.safetyMarginM + 1.5
        ? 'caution'
        : 'nominal';

  const batteryTone: DetectorTone =
    battery < 25 ? 'critical' : battery < 55 ? 'caution' : 'nominal';

  const currentTone: DetectorTone =
    sim.landslide.phase === 'impact_surge' || effCurrent > 2.8 || (mode === 'safe_fallback' && effCurrent > 2.2)
      ? 'critical'
      : effCurrent > 1.9 || xte > 3.2
        ? 'caution'
        : 'nominal';

  const modeTone: DetectorTone =
    mode === 'safe_fallback'
      ? 'critical'
      : mode === 'obstacle_avoid' || mode === 'standby'
        ? 'caution'
        : 'nominal';

  const modeLabelMap: Record<string, string> = {
    standby: 'Kutish rejimi',
    transit: 'Yo‘nalishda',
    obstacle_avoid: 'To‘siqni aylanish',
    rescue_hold: 'Qutqaruv nuqtasi',
    safe_fallback: 'Xavfsiz to‘xtash',
  };

  return [
    {
      id: 'usv-comms',
      label: 'Aloqa va ma’lumot',
      statusText:
        !commsOk || mode === 'safe_fallback'
          ? 'Uzilish / Fallback'
          : 'Sinxron faol',
      detail:
        sim.usv.targetReportRejectedReason ??
        'Dron koordinatalari qabul qilinmoqda',
      tone: commsTone,
    },
    {
      id: 'usv-clearance',
      label: 'To‘siq detektori',
      statusText: clearance > 40 ? 'Ochiq suv' : `${clearance.toFixed(1)} m`,
      detail:
        collisions > 0
          ? `To‘qnashuv qayd etildi: ${collisions}`
          : `Faol to'siqlar: ${sim.scenario.obstacles.length} · Xavfsiz: ${cfg.safetyMarginM.toFixed(1)} m`,
      tone: clearanceTone,
    },
    {
      id: 'usv-battery',
      label: 'Motor batareyasi',
      statusText: `${battery.toFixed(1)}%`,
      detail: `Tezlik ${speed.toFixed(1)} m/s · Sarf ${sim.usv.powerDrawW} W`,
      tone: batteryTone,
    },
    {
      id: 'usv-current',
      label: 'Oqim va og‘ish (XTE)',
      statusText: `${effCurrent.toFixed(2)} m/s`,
      detail:
        sim.landslide.phase === 'impact_surge'
          ? "Ko'chki to'lqini oqimni kuchaytirdi!"
          : `Og'ish ${xte.toFixed(1)} m · Loyqalik ${Math.round(sim.effectiveTurbidity * 100)}%`,
      tone: currentTone,
    },
    {
      id: 'usv-mode',
      label: 'Avtonom boshqaruv',
      statusText: modeLabelMap[mode] ?? mode,
      detail: `Rul ${(sim.usv.rudderRad * (180 / Math.PI)).toFixed(0)}°`,
      tone: modeTone,
    },
  ];
}

export function getPerceptionDetectorSummary(perception: PerceptionState): string {
  if (!perception.trackId) return 'Qidiruv';
  return `${perception.trackId} (${Math.round(perception.confidence * 100)}%)`;
}
