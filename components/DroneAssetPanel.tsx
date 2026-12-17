'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { X, Crosshair, Camera, BatteryCharging, Compass, Eye } from 'lucide-react';
import SituationDetectorList, {
  DetectorToneIcon,
  toneLabel,
  toneStyles,
} from '@/components/SituationDetectorList';
import { evaluateDroneDetectors, overallDetectorTone } from '@/lib/sim/detectors';
import { localToGeo } from '@/lib/sim/hydrology';
import { ReplayFrame, SimulationState } from '@/lib/sim/types';

interface DroneAssetPanelProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  replayFrame: ReplayFrame | null;
  onFocus3D: () => void;
  onFocusTarget3D: () => void;
  camCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  camThermalRef: React.MutableRefObject<boolean>;
}

const DRONE_MODE_UZ: Record<string, string> = {
  standby: 'Kutish',
  search_pattern: 'Qidiruv',
  track_orbit: 'Nishon orbitasi',
  rth_hold: 'Bazaga qaytish',
};

export default function DroneAssetPanel({
  open,
  onClose,
  sim,
  replayFrame,
  onFocus3D,
  onFocusTarget3D,
  camCanvasRef,
  camThermalRef,
}: DroneAssetPanelProps) {
  const [thermal, setThermal] = useState(false);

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

  if (!open) return null;

  const pos = replayFrame ? replayFrame.dronePos : sim.drone.position;
  const heading = replayFrame ? replayFrame.droneHeading : sim.drone.headingRad;
  const battery = replayFrame ? replayFrame.droneBattery : sim.drone.batteryPct;
  const powerW = replayFrame ? replayFrame.dronePowerDrawW : sim.drone.powerDrawW;
  const gimbalPitch = replayFrame
    ? replayFrame.droneGimbalPitchRad
    : sim.drone.gimbalPitchRad;
  const gimbalYaw = replayFrame
    ? replayFrame.droneGimbalYawRad
    : sim.drone.gimbalYawRad;
  const mode = replayFrame ? replayFrame.droneMode : sim.drone.mode;
  const commsOk = replayFrame ? replayFrame.droneCommsOk : sim.drone.commsOk;

  const groundSpeed = Math.hypot(sim.drone.velocity.x, sim.drone.velocity.z);
  const geo = localToGeo({ x: pos.x, z: pos.z }, sim.scenario.originGeo);
  const headingDeg = (((heading * 180) / Math.PI) % 360 + 360) % 360;
  const detectors = evaluateDroneDetectors(sim, replayFrame);
  const overall = overallDetectorTone(detectors);
  const overallSt = toneStyles(overall);

  const batteryBarClass =
    battery < 25 ? 'bg-rose-500' : battery < 55 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <aside
      aria-label="Dron bort nazorat sektori"
      className="fixed top-14 left-0 bottom-0 z-30 w-full md:w-[340px] bg-[#0B0E17] border-r border-slate-800 flex flex-col overflow-hidden"
    >
      {/* Header with 3D Focus and Close */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <DetectorToneIcon tone={overall} />
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Dron · {sim.drone.id}
            </h2>
          </div>
          <p className={`text-[11px] font-mono ${overallSt.badgeText}`}>
            Holat: {toneLabel(overall)} · {DRONE_MODE_UZ[mode] ?? mode}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onFocus3D}
            aria-label="Dronni 3D sahnada fokuslash"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-cyan-500/40 bg-cyan-950/30 text-cyan-200 hover:bg-cyan-900/40 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>3D Fokus</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dron sektorini yopish"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Live 3D Onboard Gimbal Camera */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Camera className="w-3.5 h-3.5 text-cyan-400" />
              <span>Gimbal 3D Kamerasi</span>
            </div>
            <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded-md border border-slate-800">
              <button
                type="button"
                onClick={() => setThermal(false)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  !thermal
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Optik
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
                Termal
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onFocus3D}
            title="Asosiy 3D kamerani Dronga yo'naltirish"
            className="relative w-full aspect-video rounded-lg overflow-hidden border border-slate-800 bg-[#07090E] block text-left group"
          >
            <canvas
              ref={handleCanvasRef}
              width={288}
              height={162}
              aria-label="Dron gimbal jonli 3D kamera tasviri"
              className="w-full h-full block"
            />
            <div className="px-2.5 py-1 bg-[#07090E]/90 border-t border-slate-800/80 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-300">
              <span>{thermal ? 'FLIR 640×512 TERMAL' : 'OPTIK 4K 16:9'} · 24mm (FOV {sim.drone.fovDeg}°)</span>
              <span>
                P {(gimbalPitch * (180 / Math.PI)).toFixed(0)}° / Y {(gimbalYaw * (180 / Math.PI)).toFixed(0)}°
              </span>
            </div>
            <div className="px-2.5 py-0.5 bg-[#05070A] border-t border-slate-900 text-[9px] font-mono text-cyan-400/90 flex items-center justify-between">
              <span>Optik Trapetsiya Proyeksiyasi</span>
              <span>HFOV 84.5° · 16:9 Sensor</span>
            </div>
          </button>
        </section>

        {/* Power & Battery */}
        <section className="p-3 rounded-lg border border-slate-800 bg-[#07090E] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <BatteryCharging className="w-3.5 h-3.5 text-cyan-400" />
              <span>Quvvat va Energiya</span>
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
            <span>Aloqa: {commsOk ? 'Faol (Nominal)' : 'Uzilgan'}</span>
            <span>Marshrut nuqtasi: WP-{sim.drone.waypointIndex + 1}</span>
          </div>
        </section>

        {/* Location & Flight Dynamics */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Joylashuv va Parvoz Parametrlari</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ParamBox label="WGS-84 Kenglik" value={`${geo.lat.toFixed(5)}°`} />
            <ParamBox label="WGS-84 Uzunlik" value={`${geo.lng.toFixed(5)}°`} />
            <ParamBox
              label="ENU (X / Z)"
              value={`${pos.x.toFixed(1)} / ${pos.z.toFixed(1)} m`}
            />
            <ParamBox label="Balandlik (AGL)" value={`${pos.y.toFixed(1)} m`} />
            <ParamBox label="Tezlik" value={`${groundSpeed.toFixed(1)} m/s`} />
            <ParamBox label="Yo‘nalish" value={`${headingDeg.toFixed(0)}°`} />
            <ParamBox
              label="Roll / Pitch"
              value={`${(sim.drone.rollRad * 57.3).toFixed(1)}° / ${(sim.drone.pitchRad * 57.3).toFixed(1)}°`}
            />
            <ParamBox
              label="Nishon ishonchi"
              value={
                sim.perception.trackId
                  ? `${Math.round((replayFrame ? replayFrame.confidence : sim.perception.confidence) * 100)}%`
                  : 'Qidiruvda'
              }
            />
          </div>
        </section>

        {/* Color-Coded Situation Detectors */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">
              Vaziyat Detektorlari
            </span>
            {sim.perception.trackId && (
              <button
                type="button"
                onClick={onFocusTarget3D}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200"
              >
                <Eye className="w-3 h-3" />
                <span>Nishonga fokus</span>
              </button>
            )}
          </div>
          <SituationDetectorList items={detectors} />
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
