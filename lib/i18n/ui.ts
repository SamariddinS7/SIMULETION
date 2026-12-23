import type { UiLanguage, WeatherPresetId } from '@/lib/sim/types';

export interface UiStrings {
  navTelemetry: string;
  navDam: string;
  navLibrary: string;
  navScenario: string;
  navMore: string;
  navAi: string;
  navValidation: string;
  navBotany: string;
  launchMission: string;
  pauseMission: string;
  resumeMission: string;
  restartMission: string;
  phase: string;
  usv: string;
  human: string;
  geo: string;
  mapLabel: string;
  mapExpandedTitle: string;
  hideControls: string;
  showControls: string;
  dronePanel: string;
  usvPanel: string;
  envControls: string;
  replay: string;
  exitReplay: string;
  flow: string;
  obstacles: string;
  wind: string;
  vectors: string;
  turbidity: string;
  waterLevel: string;
  landslideIdle: string;
  landslideSliding: string;
  landslideWave: string;
  landslideOvertop: string;
  weatherLabel: string;
  weather: Record<WeatherPresetId, string>;
  toolView: string;
  toolHazard: string;
  toolSurvivor: string;
  toolHintHazard: string;
  toolHintSurvivor: string;
  exportCsv: string;
  exportJson: string;
  camOverview: string;
  camDam: string;
  camRiver: string;
  camCoast: string;
  camDrone: string;
  camUsv: string;
  camTarget: string;
  camMore: string;
  camBasin: string;
  camPeak: string;
  camLake: string;
  camCity: string;
  camDelta: string;
  camTop: string;
  camStreet: string;
  camBridge: string;
  camVehicle: string;
  nextVehicle: string;
  timeLabel: string;
  timeAuto: string;
  timePause: string;
  phaseDawn: string;
  phaseNoon: string;
  phaseDusk: string;
  phaseNight: string;
  contextPaused: string;
  contextRestoring: string;
  soundOn: string;
  soundOff: string;
  graphicsQuality: string;
  qualityLow: string;
  qualityMedium: string;
  qualityHigh: string;
  qualitySoftwareNote: string;
  phaseLabels: Record<string, string>;
  usvModeLabels: Record<string, string>;
  humanStateLabels: Record<string, string>;
  droneModeLabels: Record<string, string>;
  telemetryTitle: string;
  telemetryMapTitle: string;
  telemetryReviewTitle: string;
  telemetryConfirmBtn: string;
  scenarioTitle: string;
  scenarioSubtitle: string;
  scenarioOperatingLabel: string;
  scenarioSeedLabel: string;
  validationTitle: string;
  validationSubtitle: string;
  validationRunBtn: string;
  damTitle: string;
  damSubtitle: string;
  damStatusLabels: Record<string, string>;
  dronePanelAria: string;
  usvPanelAria: string;
  roadInspector: {
    titleFallback: string;
    statusOpen: string;
    statusClosed: string;
    statusFlooded: string;
    floodDepthLabel: string;
    coastalSurgeLabel: string;
    reroutedLabel: string;
    stoppedLabel: string;
    evacuatingLabel: string;
    shelteredLabel: string;
    floodedRoadsLabel: string;
    activeBlocksSummary: string;
    closeRoadBtn: string;
    reopenRoadBtn: string;
    focusCameraBtn: string;
    clearAllBlocksBtn: string;
    triggerEvacBtn: string;
    stopEvacBtn: string;
    dismissAria: string;
    kinds: {
      valley_bridge: string;
      town_avenue: string;
      town_street: string;
      coastal_boulevard: string;
      island_path: string;
    };
    districts: {
      valley_bridge: string;
      north_town: string;
      south_town: string;
      north_beach: string;
      south_beach: string;
      island_main: string;
      island_north: string;
    };
  };
}

export const UI_STRINGS: Record<UiLanguage, UiStrings> = {
  uz: {
    navTelemetry: 'Telemetry',
    navDam: "To'g'on",
    navLibrary: 'Kutubxona',
    navScenario: 'Ssenariy',
    navMore: "Ko'proq",
    navAi: 'AI Intel',
    navValidation: 'Tekshiruv',
    navBotany: 'Botanika (80 Tur)',
    launchMission: 'Missiyani boshlash',
    pauseMission: "To'xtatish",
    resumeMission: 'Davom ettirish',
    restartMission: 'Qayta boshlash',
    phase: 'Bosqich',
    usv: 'USV',
    human: 'Odam',
    geo: 'Xatolik',
    mapLabel: 'Xarita',
    mapExpandedTitle: 'Hudud Xaritasi · 10x',
    hideControls: "Boshqaruvni yig'ish",
    showControls: "Boshqaruvni ko'rsatish",
    dronePanel: 'Dron',
    usvPanel: 'Kema',
    envControls: 'Muhit',
    replay: 'Replay',
    exitReplay: 'Chiqish',
    flow: 'Oqim',
    obstacles: "To'siqlar",
    wind: 'Shamol',
    vectors: 'Vektorlar',
    turbidity: 'Loyqalik',
    waterLevel: 'Sath',
    landslideIdle: "Tog' ko'chkisi",
    landslideSliding: "Ko'chki tushmoqda...",
    landslideWave: "Toshqin to'lqini!",
    landslideOvertop: "To'g'ondan suv toshmoqda!",
    weatherLabel: 'Ob-havo',
    weather: {
      clear: 'Ochiq',
      storm: "Bo'ron",
      fog: 'Tuman',
      dusk: 'Shom',
    },
    toolView: "Ko'rish",
    toolHazard: "To'siq +",
    toolSurvivor: 'Odam +',
    toolHintHazard: "Daryo yoki dengizga bosib yangi to'siq qo'ying",
    toolHintSurvivor: "Daryo yoki dengizga bosib odamni ko'chiring",
    exportCsv: 'CSV',
    exportJson: 'JSON',
    camOverview: 'Umumiy',
    camDam: "To'g'on",
    camRiver: 'Daryo',
    camCoast: 'Sohil',
    camDrone: 'Dron',
    camUsv: 'USV',
    camTarget: 'Nishon',
    camMore: "Ko'proq",
    camBasin: 'Hudud 10x',
    camPeak: "Tog' 4000m",
    camLake: "Ko'l & Irmoq",
    camCity: "Tog' Shahri",
    camDelta: "Qo'shilish",
    camTop: 'Yuqoridan',
    camStreet: "Ko'cha",
    camBridge: "Ko'prik",
    camVehicle: 'Avto',
    nextVehicle: 'Keyingi avto',
    timeLabel: 'Vaqt',
    timeAuto: 'Avto',
    timePause: 'Pauza',
    phaseDawn: 'Tong',
    phaseNoon: 'Peshin',
    phaseDusk: 'Shom',
    phaseNight: 'Tun',
    contextPaused: "WebGL konteksti to'xtadi",
    contextRestoring: 'Grafik kontekst tiklanishini kutmoqda.',
    soundOn: 'Ovoz',
    soundOff: 'Ovoz o‘chiq',
    graphicsQuality: 'Sifat',
    qualityLow: 'Past',
    qualityMedium: "O'rta",
    qualityHigh: 'Yuqori',
    qualitySoftwareNote: 'Software GL: CSM/AO o‘chiq',
    phaseLabels: {
      standby: 'Kutish',
      aerial_search: 'Havo qidiruvi',
      target_acquired: 'Nishon topildi',
      usv_dispatched: 'USV jo‘natildi',
      rescue_approach: 'Yaqinlashish',
      rescue_complete: 'Qutqaruv yakunlandi',
      safe_fallback: 'Xavfsiz rejim',
    },
    usvModeLabels: {
      standby: 'Kutish',
      transit: 'Yo‘nalishda',
      obstacle_avoid: 'To‘siqni aylanish',
      rescue_hold: 'Qutqaruv nuqtasi',
      safe_fallback: 'Xavfsiz to‘xtash',
    },
    humanStateLabels: {
      swimming: 'Suzmoqda',
      distress: 'Xavfda',
      fatigue: 'Charchagan',
      passive_floating: 'Passiv suzish',
      partial_submersion: 'Qisman cho‘kish',
      submerged: 'Suv ostida',
      rescue_interaction: 'Qutqaruv aloqasi',
      rescued: 'Qutqarildi',
    },
    droneModeLabels: {
      standby: 'Kutish',
      search_pattern: 'Qidiruv',
      track_orbit: 'Nishon orbitasi',
      rth_hold: 'Bazaga qaytish',
    },
    telemetryTitle: 'Missiya Telemetriyasi va Taktik Xarita',
    telemetryMapTitle: 'Topografik Hudud va Taktik Xarita',
    telemetryReviewTitle: 'Operator tasdiqlashi talab qilinadi',
    telemetryConfirmBtn: 'Nishonni tasdiqlash',
    scenarioTitle: 'Ssenariy va Fizika Parametrlari',
    scenarioSubtitle: 'Muhit, inson fiziologiyasi va nosozliklarni sozlang',
    scenarioOperatingLabel: 'Toshqin ssenariysi',
    scenarioSeedLabel: 'Tasodifiylik urug‘i (Seed)',
    validationTitle: 'Tekshiruv va Moslashtirilgan Arxitektura',
    validationSubtitle: 'Avtomatik testlar jadvali va xavfsizlik tekshiruvi',
    validationRunBtn: 'Qayta ishga tushirish',
    damTitle: "To'g'on Gidravlikasi",
    damSubtitle: 'Suv ombori sathi, shlyuzlar va suv tashlagich',
    damStatusLabels: {
      NOMINAL: 'NOMINAL HOVUZ',
      ELEVATED: "KO'TARILGAN SATX",
      HIGH_SPILL: 'SUV TASHLAGICH FAOL',
      WARNING_FLOOD: 'TOSHQIN XAVFI',
      CRITICAL_OVERTOPPING: 'XAVFLI OSHIB KETISH',
    },
    dronePanelAria: 'Dron bort nazorat sektori',
    usvPanelAria: 'Kema bort nazorat sektori',
    roadInspector: {
      titleFallback: "Yo'l Bo'lagi",
      statusOpen: 'OCHIQ',
      statusClosed: "YOPIQ (TO'SIQ)",
      statusFlooded: 'SUV BOSGAN',
      floodDepthLabel: 'Suv chuqurligi',
      coastalSurgeLabel: 'Sohil ko‘tarilishi',
      reroutedLabel: 'Aylanma oqim',
      stoppedLabel: "To'xtagan avto",
      evacuatingLabel: 'Evakuatsiya',
      shelteredLabel: 'Boshpanada',
      floodedRoadsLabel: "Suv bosgan yo'llar",
      activeBlocksSummary: "Faol yo'l to'siqlari",
      closeRoadBtn: "Yo'lni yopish (To'siq qo'yish)",
      reopenRoadBtn: "Yo'lni qayta ochish",
      focusCameraBtn: 'Kamerani qaratish',
      clearAllBlocksBtn: "Barcha to'siqlarni ochish",
      triggerEvacBtn: 'Evakuatsiya',
      stopEvacBtn: "Evak. to'xtatish",
      dismissAria: "Yo'l kartasini yopish",
      kinds: {
        valley_bridge: "Vodiy Po'lat Ko'prigi",
        town_avenue: 'Shahar Shoh Ko‘chasi',
        town_street: 'Shahar Ko‘chasi',
        coastal_boulevard: 'Sohil Bulvari',
        island_path: "Orol Yo'lagi",
      },
      districts: {
        valley_bridge: "Shimol — Janub ko'prik bog'lamasi",
        north_town: 'Shimoliy Tog‘oldi Shahri',
        south_town: 'Janubiy Tog‘oldi Shahri',
        north_beach: 'Shimoliy Plyaj Hududi',
        south_beach: 'Janubiy Plyaj Hududi',
        island_main: 'Markaziy Orol',
        island_north: 'Shimoliy Orol',
      },
    },
  },
  en: {
    navTelemetry: 'Telemetry',
    navDam: 'Dam',
    navLibrary: 'Library',
    navScenario: 'Scenario',
    navMore: 'More',
    navAi: 'AI Intel',
    navValidation: 'Validation',
    navBotany: 'Botany (80 spp)',
    launchMission: 'Launch Mission',
    pauseMission: 'Pause Mission',
    resumeMission: 'Resume Mission',
    restartMission: 'Restart Mission',
    phase: 'Phase',
    usv: 'USV',
    human: 'Human',
    geo: 'Geo Err',
    mapLabel: 'Map',
    mapExpandedTitle: 'Basin Map · 10x',
    hideControls: 'Hide Controls',
    showControls: 'Show Controls',
    dronePanel: 'Drone',
    usvPanel: 'USV',
    envControls: 'Env',
    replay: 'Replay',
    exitReplay: 'Exit',
    flow: 'Flow',
    obstacles: 'Obstacles',
    wind: 'Wind',
    vectors: 'Vectors',
    turbidity: 'Turbidity',
    waterLevel: 'Level',
    landslideIdle: 'Landslide',
    landslideSliding: 'Sliding...',
    landslideWave: 'Surge wave!',
    landslideOvertop: 'Dam overtopping!',
    weatherLabel: 'Weather',
    weather: {
      clear: 'Clear',
      storm: 'Storm',
      fog: 'Fog',
      dusk: 'Dusk',
    },
    toolView: 'View',
    toolHazard: 'Hazard +',
    toolSurvivor: 'Survivor +',
    toolHintHazard: 'Click the river or sea to drop a floating hazard',
    toolHintSurvivor: 'Click the river or sea to relocate the survivor',
    exportCsv: 'CSV',
    exportJson: 'JSON',
    camOverview: 'Overview',
    camDam: 'Dam',
    camRiver: 'River',
    camCoast: 'Coast',
    camDrone: 'Drone',
    camUsv: 'USV',
    camTarget: 'Target',
    camMore: 'More',
    camBasin: 'Basin 10x',
    camPeak: 'Peak 4000m',
    camLake: 'Lake & Streams',
    camCity: 'Foothill City',
    camDelta: 'Estuary',
    camTop: 'Top-Down',
    camStreet: 'Street',
    camBridge: 'Bridge',
    camVehicle: 'Vehicle',
    nextVehicle: 'Next Vehicle',
    timeLabel: 'Time',
    timeAuto: 'Auto',
    timePause: 'Pause',
    phaseDawn: 'Dawn',
    phaseNoon: 'Noon',
    phaseDusk: 'Dusk',
    phaseNight: 'Night',
    contextPaused: 'WebGL context paused',
    contextRestoring: 'Waiting for graphics context restoration.',
    soundOn: 'Audio',
    soundOff: 'Muted',
    graphicsQuality: 'Quality',
    qualityLow: 'Low',
    qualityMedium: 'Medium',
    qualityHigh: 'High',
    qualitySoftwareNote: 'Software GL: CSM/AO off',
    phaseLabels: {
      standby: 'Standby',
      aerial_search: 'Aerial Search',
      target_acquired: 'Target Acquired',
      usv_dispatched: 'USV Dispatched',
      rescue_approach: 'Rescue Approach',
      rescue_complete: 'Rescue Complete',
      safe_fallback: 'Safe Fallback',
    },
    usvModeLabels: {
      standby: 'Standby',
      transit: 'Transit',
      obstacle_avoid: 'Obstacle Avoid',
      rescue_hold: 'Rescue Hold',
      safe_fallback: 'Safe Fallback',
    },
    humanStateLabels: {
      swimming: 'Swimming',
      distress: 'Distress',
      fatigue: 'Fatigue',
      passive_floating: 'Passive Float',
      partial_submersion: 'Partial Subm.',
      submerged: 'Submerged',
      rescue_interaction: 'Rescue Contact',
      rescued: 'Rescued',
    },
    droneModeLabels: {
      standby: 'Standby',
      search_pattern: 'Search Pattern',
      track_orbit: 'Target Orbit',
      rth_hold: 'Return Hold',
    },
    telemetryTitle: 'Mission Telemetry & Tactical Map',
    telemetryMapTitle: 'Topographic Basin & Tactical Map',
    telemetryReviewTitle: 'Operator Review Required',
    telemetryConfirmBtn: 'Confirm Operator Target Verification',
    scenarioTitle: 'Scenario & Physics Parameters',
    scenarioSubtitle: 'Configure environment, physiology & fault injection',
    scenarioOperatingLabel: 'Operating Flood Scenario',
    scenarioSeedLabel: 'Deterministic Random Seed',
    validationTitle: 'Verification & Adapted Stack',
    validationSubtitle: 'Automated Test Matrix · Safety & Architecture',
    validationRunBtn: 'Run Suite',
    damTitle: 'Dam Hydraulics',
    damSubtitle: 'Reservoir elevation, sluice gates & spillway',
    damStatusLabels: {
      NOMINAL: 'NOMINAL POOL',
      ELEVATED: 'ELEVATED LEVEL',
      HIGH_SPILL: 'SPILLWAY ACTIVE',
      WARNING_FLOOD: 'FLOOD WARNING',
      CRITICAL_OVERTOPPING: 'CRITICAL OVERTOPPING',
    },
    dronePanelAria: 'Drone onboard control sector',
    usvPanelAria: 'USV onboard control sector',
    roadInspector: {
      titleFallback: 'Road Segment',
      statusOpen: 'OPEN',
      statusClosed: 'CLOSED (BARRICADE)',
      statusFlooded: 'FLOODED',
      floodDepthLabel: 'Water Depth',
      coastalSurgeLabel: 'Coastal Surge',
      reroutedLabel: 'Rerouted',
      stoppedLabel: 'Stopped',
      evacuatingLabel: 'Evacuating',
      shelteredLabel: 'Sheltered',
      floodedRoadsLabel: 'Flooded Roads',
      activeBlocksSummary: 'Active Roadblocks',
      closeRoadBtn: 'Close Road (Place Barricade)',
      reopenRoadBtn: 'Reopen Road',
      focusCameraBtn: 'Focus Camera',
      clearAllBlocksBtn: 'Clear All',
      triggerEvacBtn: 'Evacuate',
      stopEvacBtn: 'End Evac',
      dismissAria: 'Close road inspector',
      kinds: {
        valley_bridge: 'Valley Steel Truss Bridge',
        town_avenue: 'Town Main Avenue',
        town_street: 'Foothill Street',
        coastal_boulevard: 'Coastal Boulevard',
        island_path: 'Island Walkway',
      },
      districts: {
        valley_bridge: 'North–South Valley Crossing',
        north_town: 'North Foothill Town',
        south_town: 'South Foothill Town',
        north_beach: 'North Beachfront',
        south_beach: 'South Beachfront',
        island_main: 'Markaziy Island',
        island_north: 'North Island',
      },
    },
  },
};

export const UI_LANGUAGE_STORAGE_KEY = 'hydrotwin-ui-lang-v1';
