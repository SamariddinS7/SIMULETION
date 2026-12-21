'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Crosshair,
  Camera,
  BatteryCharging,
  Anchor,
  Eye,
  Box,
  RotateCcw,
  Upload,
} from 'lucide-react';
import SituationDetectorList, {
  DetectorToneIcon,
  toneLabel,
  toneStyles,
} from '@/components/SituationDetectorList';
import { validateGltfBinary } from '@/lib/models/gltfValidation';
import { LibraryModelMeta, PlacedModelInstance } from '@/lib/models/placement';
import { evaluateUsvDetectors, overallDetectorTone } from '@/lib/sim/detectors';
import { localToGeo, sampleWaterField, sampleWindField } from '@/lib/sim/hydrology';
import { UI_STRINGS } from '@/lib/i18n/ui';
import { ReplayFrame, SimulationState, UiLanguage } from '@/lib/sim/types';

interface UsvAssetPanelProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  replayFrame: ReplayFrame | null;
  onFocus3D: () => void;
  onFocusTarget3D: () => void;
  camCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  camThermalRef: React.MutableRefObject<boolean>;
  libraryModels: LibraryModelMeta[];
  activeCustomUsv: PlacedModelInstance | null;
  onSelectCustomUsv: (model: LibraryModelMeta | null) => void;
  onUpdateCustomUsvTransform: (patch: {
    scaleMultiplier?: number;
    rotationDeg?: number;
  }) => void;
  onUploadAndUseAsUsv: (file: File, customName: string) => Promise<void>;
  uiLang?: UiLanguage;
}

export default function UsvAssetPanel({
  open,
  onClose,
  sim,
  replayFrame,
  onFocus3D,
  onFocusTarget3D,
  camCanvasRef,
  camThermalRef,
  libraryModels,
  activeCustomUsv,
  onSelectCustomUsv,
  onUpdateCustomUsvTransform,
  onUploadAndUseAsUsv,
  uiLang = 'uz',
}: UsvAssetPanelProps) {
  const [thermal, setThermal] = useState(false);
  const t = UI_STRINGS[uiLang];
  const isUz = uiLang === 'uz';
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    camThermalRef.current = thermal;
  }, [thermal, camThermalRef]);

  useEffect(() => {
    if (!open) {
      camCanvasRef.current = null;
    }
  }, [open, camCanvasRef]);

  const handleCanvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      camCanvasRef.current = node;
    },
    [camCanvasRef]
  );

  const handleDirectUsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploading(true);
    try {
      const buf = await file.arrayBuffer();
      const check = validateGltfBinary(buf, file.name);
      if (!check.valid) {
        setUploadError(check.reason);
        e.target.value = '';
        return;
      }
      const cleanName = file.name.replace(/\.(glb|gltf)$/i, '').trim() || 'hitem3d';
      await onUploadAndUseAsUsv(file, cleanName);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  if (!open) return null;

  const ux = replayFrame ? replayFrame.usvX : sim.usv.x;
  const uz = replayFrame ? replayFrame.usvZ : sim.usv.z;
  const uHeading = replayFrame ? replayFrame.usvHeading : sim.usv.headingRad;
  const uSpeed = replayFrame ? replayFrame.usvSpeed : sim.usv.speedMps;
  const battery = replayFrame ? replayFrame.usvBattery : sim.usv.batteryPct;
  const powerW = replayFrame ? replayFrame.usvPowerDrawW : sim.usv.powerDrawW;
  const throttle = replayFrame ? replayFrame.usvThrottle : sim.usv.throttle;
  const rudderRad = replayFrame ? replayFrame.usvRudderRad : sim.usv.rudderRad;
  const clearance = replayFrame
    ? replayFrame.usvClearanceM
    : sim.usv.minObstacleClearanceM;
  const mode = replayFrame ? replayFrame.usvMode : sim.usv.mode;

  const geo = localToGeo({ x: ux, z: uz }, sim.scenario.originGeo);
  const headingDeg = (((uHeading * 180) / Math.PI) % 360 + 360) % 360;
  const sampleTime = replayFrame ? replayFrame.timeS : sim.timeS;
  const waterSample = sampleWaterField(ux, uz, sim.config, sim.scenario, sampleTime);
  const windSample = sampleWindField(
    ux,
    uz,
    sim.config,
    sim.scenario,
    sampleTime,
    sim.landslide.surgeIntensity
  );
  const hx = replayFrame ? replayFrame.humanX : sim.human.x;
  const hz = replayFrame ? replayFrame.humanZ : sim.human.z;
  const distToTarget = sim.human.present ? Math.hypot(hx - ux, hz - uz) : null;

  const detectors = evaluateUsvDetectors(sim, replayFrame, uiLang);
  const overall = overallDetectorTone(detectors);
  const overallSt = toneStyles(overall);

  const batteryBarClass =
    battery < 25 ? 'bg-rose-500' : battery < 55 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <aside
      aria-label={t.usvPanelAria}
      className="fixed top-14 right-0 bottom-0 z-30 w-full md:w-[340px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      {/* Header with 3D Focus and Close */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <DetectorToneIcon tone={overall} />
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              {t.usvPanel} · {activeCustomUsv ? activeCustomUsv.modelName : sim.usv.id}
            </h2>
          </div>
          <p className={`text-[11px] font-mono ${overallSt.badgeText}`}>
            {toneLabel(overall)} · {t.usvModeLabels[mode] ?? mode}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onFocus3D}
            aria-label={t.usvPanelAria}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-orange-500/40 bg-orange-950/30 text-orange-200 hover:bg-orange-900/40 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{isUz ? '3D Fokus' : 'Focus 3D'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUz ? 'Kema sektorini yopish' : 'Close USV panel'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Live 3D Bow Camera */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Camera className="w-3.5 h-3.5 text-orange-400" />
              <span>{isUz ? 'Kema 3D Kamerasi' : 'USV 3D Feed'}</span>
            </div>
            <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded-md border border-slate-800">
              <button
                type="button"
                onClick={() => setThermal(false)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  !thermal
                    ? 'bg-slate-800 text-orange-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isUz ? 'Optik' : 'Optical'}
              </button>
              <button
                type="button"
                onClick={() => setThermal(true)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  thermal
                    ? 'bg-amber-950/60 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isUz ? 'Termal' : 'Thermal'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onFocus3D}
            title={isUz ? "Asosiy 3D kamerani Kemaga yo'naltirish" : 'Focus main 3D camera on USV'}
            className="relative w-full aspect-video rounded-lg overflow-hidden border border-slate-800 bg-[#07090E] block text-left"
          >
            <canvas
              ref={handleCanvasRef}
              width={288}
              height={162}
              aria-label={isUz ? "Kema tumshug'i jonli 3D kamera tasviri" : 'USV bow live 3D camera feed'}
              className="w-full h-full block"
            />
            <div className="px-2.5 py-1 bg-[#07090E]/90 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-300">
              <span>{thermal ? (isUz ? 'FLIR TERMAL' : 'FLIR THERMAL') : (isUz ? 'TUMSHUQ RGB' : 'BOW RGB')} · FOV 64°</span>
              <span>
                {distToTarget !== null ? `${isUz ? 'Nishon' : 'Target'}: ${distToTarget.toFixed(1)} m` : (isUz ? 'Kutish' : 'Standby')}
              </span>
            </div>
          </button>
        </section>

        {/* Custom 3D Vessel Model Switcher */}
        <section className="p-3 rounded-lg border border-slate-800 bg-[#07090E] space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <Box className="w-3.5 h-3.5 text-orange-400" />
              <span>{isUz ? 'Kema 3D Modeli' : 'USV 3D Model'}</span>
            </span>
            <span
              data-testid="active-usv-model-label"
              className="text-[10px] font-mono text-orange-300 truncate max-w-[140px]"
            >
              {activeCustomUsv ? activeCustomUsv.modelName : (isUz ? 'Standart Katamaran' : 'Default Catamaran')}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label={isUz ? 'USV uchun 3D model tanlash' : 'Select custom 3D USV model'}
              data-testid="usv-model-select"
              value={activeCustomUsv?.modelId ?? ''}
              onChange={(e) => {
                const id = e.target.value;
                if (!id) {
                  onSelectCustomUsv(null);
                } else {
                  const found = libraryModels.find((m) => m.id === id) ?? null;
                  onSelectCustomUsv(found);
                }
              }}
              className="flex-1 px-2 py-1.5 text-[11px] rounded-md bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-orange-400"
            >
              <option value="">{isUz ? 'Standart USV Katamaran' : 'Default USV Catamaran'}</option>
              {libraryModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.fileName})
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-cyan-300 cursor-pointer shrink-0">
              <Upload className="w-3 h-3" />
              <span>{uploading ? '...' : '.GLB'}</span>
              <input
                type="file"
                accept=".glb,.gltf"
                data-testid="usv-direct-upload-input"
                onChange={handleDirectUsvUpload}
                className="sr-only"
              />
            </label>
          </div>

          {uploadError && (
            <div className="p-2 rounded border border-rose-500/40 bg-rose-950/30 text-[10px] text-rose-200">
              {uploadError}
            </div>
          )}

          {activeCustomUsv && (
            <div className="space-y-2 pt-1.5 border-t border-slate-800/80">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-mono text-slate-400">{isUz ? 'Burilish:' : 'Rotation:'}</span>
                <div className="flex items-center gap-1">
                  {[0, 90, 180, 270].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => onUpdateCustomUsvTransform({ rotationDeg: deg })}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                        Math.round(activeCustomUsv.rotationDeg) === deg
                          ? 'border-orange-500 bg-orange-950/50 text-orange-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                <span>{isUz ? 'Masshtab:' : 'Scale:'}</span>
                <input
                  aria-label={isUz ? 'Maxsus USV masshtabi' : 'Custom USV scale'}
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.1"
                  value={activeCustomUsv.scaleMultiplier}
                  onChange={(e) =>
                    onUpdateCustomUsvTransform({
                      scaleMultiplier: parseFloat(e.target.value),
                    })
                  }
                  className="flex-1 accent-orange-400 h-1 bg-slate-800 rounded cursor-pointer"
                />
                <span className="text-orange-300 w-8 text-right">
                  {activeCustomUsv.scaleMultiplier.toFixed(1)}x
                </span>
              </div>

              <button
                type="button"
                data-testid="restore-default-usv-btn"
                onClick={() => onSelectCustomUsv(null)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[11px] text-slate-300 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isUz ? 'Standart USV ga qaytarish' : 'Restore Default USV'}</span>
              </button>
            </div>
          )}
        </section>

        {/* Power & Propulsion */}
        <section className="p-3 rounded-lg border border-slate-800 bg-[#07090E] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <BatteryCharging className="w-3.5 h-3.5 text-orange-400" />
              <span>{isUz ? 'Quvvat va Dvigatel' : 'Power & Propulsion'}</span>
            </span>
            <span className="font-mono tabular-nums text-slate-100 font-semibold">
              {battery.toFixed(1)}% · {powerW} W
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all duration-200 ${batteryBarClass}`}
              style={{ width: `${Math.max(2, Math.min(100, battery))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>{isUz ? 'Gaz' : 'Throttle'}: {Math.round(throttle * 100)}%</span>
            <span>{isUz ? 'Rul' : 'Rudder'}: {(rudderRad * (180 / Math.PI)).toFixed(0)}°</span>
          </div>
        </section>

        {/* Location & Hydrodynamics */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <Anchor className="w-3.5 h-3.5 text-orange-400" />
            <span>{isUz ? 'Joylashuv va Gidrodinamika' : 'Position & Hydrodynamics'}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ParamBox label={isUz ? 'WGS-84 Kenglik' : 'WGS-84 Latitude'} value={`${geo.lat.toFixed(5)}°`} />
            <ParamBox label={isUz ? 'WGS-84 Uzunlik' : 'WGS-84 Longitude'} value={`${geo.lng.toFixed(5)}°`} />
            <ParamBox
              label="ENU (X / Z)"
              value={`${ux.toFixed(1)} / ${uz.toFixed(1)} m`}
            />
            <ParamBox label={isUz ? 'Kema tezligi' : 'Vessel Speed'} value={`${uSpeed.toFixed(1)} m/s`} />
            <ParamBox label={isUz ? 'Yo‘nalish' : 'Heading'} value={`${headingDeg.toFixed(0)}°`} />
            <ParamBox
              label={isUz ? 'Oqim / Chuqurlik' : 'Current / Depth'}
              value={`${waterSample.speedMps.toFixed(1)} m/s · ${waterSample.depthM.toFixed(1)}m`}
            />
            <ParamBox
              label={isUz ? 'Shamol / Turbulentlik' : 'Wind / Turbulence'}
              value={`${windSample.speedMps.toFixed(1)} m/s · ${Math.round(windSample.turbulence * 100)}%`}
            />
            <ParamBox
              label={isUz ? 'To‘siq masofasi' : 'Clearance'}
              value={clearance > 40 ? (isUz ? 'Ochiq (>40m)' : 'Clear (>40m)') : `${clearance.toFixed(1)} m`}
            />
            <ParamBox
              label={isUz ? 'XTE / To‘qnashuv' : 'XTE / Collisions'}
              value={`${sim.usv.crossTrackErrorM.toFixed(1)}m · ${sim.usv.collisionCount}`}
            />
          </div>
        </section>

        {/* Color-Coded Situation Detectors */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">
              {isUz ? 'Vaziyat Detektorlari' : 'Situation Detectors'}
            </span>
            {sim.human.present && (
              <button
                type="button"
                onClick={onFocusTarget3D}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200"
              >
                <Eye className="w-3 h-3" />
                <span>{isUz ? 'Nishonga fokus' : 'Focus Target'}</span>
              </button>
            )}
          </div>
          <SituationDetectorList items={detectors} uiLang={uiLang} />
        </section>
      </div>
    </aside>
  );
}

function ParamBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2.5 py-2 rounded-lg border border-slate-800 bg-[#07090E]">
      <div className="text-[10px] text-slate-400 truncate">{label}</div>
      <div className="mt-0.5 text-xs font-mono font-semibold tabular-nums text-slate-100 truncate">
        {value}
      </div>
    </div>
  );
}
