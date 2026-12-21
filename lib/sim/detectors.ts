import {
  DetectorTone,
  MissionConfig,
  PerceptionState,
  ReplayFrame,
  SimulationState,
  SituationDetectorItem,
  UiLanguage,
} from './types';

export function overallDetectorTone(items: SituationDetectorItem[]): DetectorTone {
  if (items.some((i) => i.tone === 'critical')) return 'critical';
  if (items.some((i) => i.tone === 'caution')) return 'caution';
  return 'nominal';
}

export function evaluateDroneDetectors(
  sim: SimulationState,
  replayFrame: ReplayFrame | null,
  uiLang: UiLanguage = 'uz'
): SituationDetectorItem[] {
  const isEn = uiLang === 'en';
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
  let lockStatus = isEn ? 'Searching' : 'Qidiruvda';
  let lockDetail = isEn ? 'Scanning rescue corridor' : 'Qutqaruv sektori skanerlanmoqda';
  if (mode === 'rth_hold') {
    lockTone = 'critical';
    lockStatus = isEn ? 'RTH Guard' : 'RTH Himoya';
    lockDetail = isEn ? 'Low battery return-to-home' : 'Kam quvvat sababli bazaga qaytish';
  } else if (hasLock && conf >= 0.72) {
    lockTone = 'nominal';
    lockStatus = isEn ? 'Target Locked' : 'Nishon Ushlangan';
    lockDetail = isEn ? `Confidence ${Math.round(conf * 100)}%` : `Ishonchlilik ${Math.round(conf * 100)}%`;
  } else if (hasLock) {
    lockTone = 'caution';
    lockStatus = isEn ? 'Weak Signal' : 'Kuchsiz Signal';
    lockDetail = isEn
      ? `Haze/glare impact (${Math.round(conf * 100)}%)`
      : `Tuman/porlash ta’siri (${Math.round(conf * 100)}%)`;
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
      label: isEn ? 'Comms Link' : 'Aloqa kanali',
      statusText: commsOk ? (isEn ? 'Stable' : 'Barqaror') : isEn ? 'Lost' : 'Uzilgan',
      detail: commsOk
        ? isEn
          ? 'Streaming coordinates to USV'
          : 'USV ga koordinata uzatilmoqda'
        : isEn
          ? 'Radio link temporarily interrupted'
          : 'Radio kanal vaqtincha uzildi',
      tone: commsTone,
    },
    {
      id: 'drone-battery',
      label: isEn ? 'Battery Reserve' : 'Quvvat zaxirasi',
      statusText: `${battery.toFixed(1)}%`,
      detail:
        batteryTone === 'critical'
          ? isEn
            ? 'Critical level (<25%)'
            : 'Kritik daraja (<25%)'
          : batteryTone === 'caution'
            ? isEn
              ? 'Moderate draw'
              : 'O‘rtacha sarf'
            : isEn
              ? 'Nominal for flight'
              : 'Parvoz uchun yetarli',
      tone: batteryTone,
    },
    {
      id: 'drone-lock',
      label: isEn ? 'Optical/Thermal Detector' : 'Optik/Termal detektor',
      statusText: lockStatus,
      detail: lockDetail,
      tone: lockTone,
    },
    {
      id: 'drone-wind',
      label: sim.landslide.active
        ? isEn
          ? 'Landslide & Visibility'
          : "Ko'chki va ko'rinish"
        : isEn
          ? 'Wind & Visibility'
          : 'Shamol va ko‘rinish',
      statusText: sim.landslide.active
        ? isEn
          ? 'Landslide!'
          : "Ko'chki xavfi!"
        : `${cfg.windSpeedMps.toFixed(1)} m/s`,
      detail: isEn
        ? `Glare ${Math.round(cfg.sunGlare * 100)}% · turbidity ${Math.round(sim.effectiveTurbidity * 100)}%`
        : `Porlash ${Math.round(cfg.sunGlare * 100)}% · loyqalik ${Math.round(sim.effectiveTurbidity * 100)}%`,
      tone: envTone,
    },
    {
      id: 'drone-geo',
      label: isEn ? 'Lidar / Geolocation' : 'Lidar / Geolokatsiya',
      statusText: unc !== null ? `±${unc.toFixed(1)} m` : isEn ? 'Waiting' : 'Kutilmoqda',
      detail: cfg.rangeSensorAvailable
        ? isEn
          ? 'Laser rangefinder active'
          : 'Lazer balandlik o‘lchagich faol'
        : isEn
          ? 'Range sensor off (estimated)'
          : 'Range sensor o‘chirilgan (taxminiy)',
      tone: sensorTone,
    },
  ];
}

export function evaluateUsvDetectors(
  sim: SimulationState,
  replayFrame: ReplayFrame | null,
  uiLang: UiLanguage = 'uz'
): SituationDetectorItem[] {
  const isEn = uiLang === 'en';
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

  const modeLabelMap: Record<string, string> = isEn
    ? {
        standby: 'Standby',
        transit: 'Transit',
        obstacle_avoid: 'Obstacle Avoid',
        rescue_hold: 'Rescue Hold',
        safe_fallback: 'Safe Fallback',
      }
    : {
        standby: 'Kutish rejimi',
        transit: 'Yo‘nalishda',
        obstacle_avoid: 'To‘siqni aylanish',
        rescue_hold: 'Qutqaruv nuqtasi',
        safe_fallback: 'Xavfsiz to‘xtash',
      };

  return [
    {
      id: 'usv-comms',
      label: isEn ? 'Comms & Target Feed' : 'Aloqa va ma’lumot',
      statusText:
        !commsOk || mode === 'safe_fallback'
          ? isEn
            ? 'Outage / Fallback'
            : 'Uzilish / Fallback'
          : isEn
            ? 'Synced Active'
            : 'Sinxron faol',
      detail:
        sim.usv.targetReportRejectedReason ??
        (isEn
          ? 'Receiving live drone target updates'
          : 'Dron koordinatalari qabul qilinmoqda'),
      tone: commsTone,
    },
    {
      id: 'usv-clearance',
      label: isEn ? 'Obstacle Detector' : 'To‘siq detektori',
      statusText: clearance > 40 ? (isEn ? 'Open water' : 'Ochiq suv') : `${clearance.toFixed(1)} m`,
      detail:
        collisions > 0
          ? isEn
            ? `Collisions logged: ${collisions}`
            : `To‘qnashuv qayd etildi: ${collisions}`
          : isEn
            ? `Active hazards: ${sim.scenario.obstacles.length} · Margin: ${cfg.safetyMarginM.toFixed(1)} m`
            : `Faol to'siqlar: ${sim.scenario.obstacles.length} · Xavfsiz: ${cfg.safetyMarginM.toFixed(1)} m`,
      tone: clearanceTone,
    },
    {
      id: 'usv-battery',
      label: isEn ? 'Propulsion Battery' : 'Motor batareyasi',
      statusText: `${battery.toFixed(1)}%`,
      detail: isEn
        ? `Speed ${speed.toFixed(1)} m/s · Draw ${sim.usv.powerDrawW} W`
        : `Tezlik ${speed.toFixed(1)} m/s · Sarf ${sim.usv.powerDrawW} W`,
      tone: batteryTone,
    },
    {
      id: 'usv-current',
      label: isEn ? 'Current & Drift (XTE)' : 'Oqim va og‘ish (XTE)',
      statusText: `${effCurrent.toFixed(2)} m/s`,
      detail:
        sim.landslide.phase === 'impact_surge'
          ? isEn
            ? 'Landslide surge accelerated flow!'
            : "Ko'chki to'lqini oqimni kuchaytirdi!"
          : isEn
            ? `Cross-track ${xte.toFixed(1)} m · Turbidity ${Math.round(sim.effectiveTurbidity * 100)}%`
            : `Og'ish ${xte.toFixed(1)} m · Loyqalik ${Math.round(sim.effectiveTurbidity * 100)}%`,
      tone: currentTone,
    },
    {
      id: 'usv-mode',
      label: isEn ? 'Autonomy Controller' : 'Avtonom boshqaruv',
      statusText: modeLabelMap[mode] ?? mode,
      detail: isEn
        ? `Rudder ${(sim.usv.rudderRad * (180 / Math.PI)).toFixed(0)}°`
        : `Rul ${(sim.usv.rudderRad * (180 / Math.PI)).toFixed(0)}°`,
      tone: modeTone,
    },
  ];
}

export function getPerceptionDetectorSummary(
  perception: PerceptionState,
  uiLang: UiLanguage = 'uz'
): string {
  if (!perception.trackId) return uiLang === 'en' ? 'Searching' : 'Qidiruv';
  return `${perception.trackId} (${Math.round(perception.confidence * 100)}%)`;
}
