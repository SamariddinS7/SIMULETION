'use client';

import React from 'react';
import {
  X,
  Waves,
  Droplets,
  CloudRain,
  Gauge,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RotateCcw,
  Mountain,
  Eye,
  Sliders,
  Activity,
  Play,
  Pause,
  Camera,
  Upload,
  FolderOpen,
} from 'lucide-react';
import { validateGltfBinary } from '@/lib/models/gltfValidation';
import {
  HydraulicInputParams,
  HydraulicTelemetry,
} from '@/lib/dam/physics';
import { SimulationState } from '@/lib/sim/types';

export type DamSubCameraPreset = 'dam_landslide' | 'dam_crest' | 'dam_sluice' | 'dam_upstream';

interface DamHydraulicsDrawerProps {
  open: boolean;
  onClose: () => void;
  telemetry: HydraulicTelemetry;
  inputs: HydraulicInputParams;
  onUpdateInputs: (patch: Partial<HydraulicInputParams>) => void;
  onResetDam: () => void;
  onTriggerLandslide?: () => void;
  onFocusDamCamera: (preset?: DamSubCameraPreset) => void;
  activeCameraPreset?: string;
  damRunning: boolean;
  onToggleDamRunning: () => void;
  damSpeed: 1 | 2 | 5;
  onSetDamSpeed: (spd: 1 | 2 | 5) => void;
  onOpenStudioMode?: () => void;
  onLoadCustomDam?: (url: string) => void;
  hasCustomDam?: boolean;
  onRestoreDefaultDam?: () => void;
  sim?: SimulationState;
}

export default function DamHydraulicsDrawer({
  open,
  onClose,
  telemetry,
  inputs,
  onUpdateInputs,
  onResetDam,
  onTriggerLandslide,
  onFocusDamCamera,
  activeCameraPreset,
  damRunning,
  onToggleDamRunning,
  damSpeed,
  onSetDamSpeed,
  onOpenStudioMode,
  onLoadCustomDam,
  hasCustomDam = false,
  onRestoreDefaultDam,
  sim,
}: DamHydraulicsDrawerProps) {
  const [damUploadError, setDamUploadError] = React.useState('');
  if (!open) return null;

  const capacityPct = Math.min(110, Math.max(0, telemetry.capacityPct));
  const capacityBarColor =
    capacityPct > 100
      ? 'bg-rose-500'
      : capacityPct > 90
      ? 'bg-amber-500'
      : capacityPct > 80
      ? 'bg-cyan-500'
      : 'bg-emerald-500';

  const statusConfig = {
    NOMINAL: {
      label: 'NOMINAL HOVUZ',
      badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
      icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
    },
    ELEVATED: {
      label: "KO'TARILGAN SATX",
      badgeClass: 'bg-blue-950/80 text-blue-300 border-blue-700/60',
      icon: <ShieldCheck className="w-4 h-4 text-blue-400" />,
    },
    HIGH_SPILL: {
      label: 'SUV TASHLAGICH FAOL',
      badgeClass: 'bg-cyan-950/80 text-cyan-300 border-cyan-700/60',
      icon: <Waves className="w-4 h-4 text-cyan-400" />,
    },
    WARNING_FLOOD: {
      label: 'TOSHQIN XAVFI',
      badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-700/60',
      icon: <AlertTriangle className="w-4 h-4 text-amber-400" />,
    },
    CRITICAL_OVERTOPPING: {
      label: 'XAVFLI OSHIB KETISH (OVERTOP)',
      badgeClass: 'bg-rose-950/90 text-rose-200 border-rose-600 font-bold',
      icon: <ShieldAlert className="w-4 h-4 text-rose-400" />,
    },
  }[telemetry.structuralStatus];

  const camViews: { id: DamSubCameraPreset; label: string }[] = [
    { id: 'dam_landslide', label: 'Umumiy' },
    { id: 'dam_crest', label: 'Qirg‘oq Yo‘l' },
    { id: 'dam_sluice', label: 'Pastki Shlyuz' },
    { id: 'dam_upstream', label: 'Yuqori Ko‘l' },
  ];

  return (
    <aside
      aria-label="To'g'on Gidravlikasi va Fizika Simulyatsiyasi"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[480px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden shadow-2xl"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 shrink-0 bg-[#07090e]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
            <Waves className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              To&apos;g&apos;on Gidravlikasi &amp; Fizika
            </h2>
            <p className="text-[11px] text-slate-400 font-mono">
              Real-vaqt dV/dt Oqim Balansi • PBR To&apos;g&apos;on Modeli
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Yopish"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs text-slate-200">
        {/* Status Alert Banner */}
        <div
          className={`flex items-center justify-between p-3 rounded-xl border ${statusConfig.badgeClass}`}
        >
          <div className="flex items-center gap-2 font-bold tracking-wide">
            {statusConfig.icon}
            <span>{statusConfig.label}</span>
          </div>
          <div className="text-right font-mono">
            <div className="text-[10px] text-slate-400 uppercase">Sig&apos;im</div>
            <div className="text-xs font-bold">{capacityPct.toFixed(1)}%</div>
          </div>
        </div>

        {/* Independent Dam Playback, Speed & Studio Shortcut */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDamRunning}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold transition-colors ${
              damRunning
                ? 'bg-emerald-600/25 border border-emerald-500/60 text-emerald-200 hover:bg-emerald-600/35'
                : 'bg-cyan-600 hover:bg-cyan-500 text-white'
            }`}
          >
            {damRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{damRunning ? 'Fizika Faol' : 'Fizikani Yoqish'}</span>
          </button>

          <div className="flex items-center gap-1 bg-slate-950/90 p-1 rounded-lg border border-slate-800">
            {([1, 2, 5] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onSetDamSpeed(spd)}
                className={`px-2 py-1 text-[11px] font-mono rounded transition-colors ${
                  damSpeed === spd
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {onOpenStudioMode && (
            <button
              type="button"
              onClick={onOpenStudioMode}
              className="ml-auto flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-medium transition-colors"
              title="Alohida Kanyon Studiya Ko'rinishi"
            >
              <Eye className="w-3.5 h-3.5 text-cyan-400" />
              <span>Kanyon Studiya</span>
            </button>
          )}
        </div>

        {/* Load .GLB Model File Input Button Card */}
        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
            <span>Maxsus 3D To&apos;g&apos;on Modelini Yuklash (.GLB / .GLTF)</span>
          </div>
          <label className="flex items-center justify-center px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer transition-colors text-xs font-medium">
            <Upload className="w-4 h-4 mr-2 text-cyan-400" />
            <span>.GLB / .GLTF Faylni Tanlang</span>
            <input
              type="file"
              accept=".glb,.gltf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file || !onLoadCustomDam) return;
                const buf = await file.arrayBuffer();
                const check = validateGltfBinary(buf, file.name);
                if (!check.valid) {
                  setDamUploadError(check.reason);
                  e.target.value = '';
                  return;
                }
                setDamUploadError('');
                const url = URL.createObjectURL(file);
                onLoadCustomDam(url);
              }}
            />
          </label>
          {damUploadError && (
            <div className="p-2 rounded-lg border border-rose-500/40 bg-rose-950/30 text-[11px] text-rose-200">
              {damUploadError}
            </div>
          )}
          {hasCustomDam && onRestoreDefaultDam && (
            <button
              type="button"
              onClick={onRestoreDefaultDam}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-cyan-300 border border-cyan-500/40 transition-colors text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Standart Beton To&apos;g&apos;onga Qaytish</span>
            </button>
          )}
          <p className="text-[10px] text-slate-400 font-mono">
            Kompyuteringizdan .glb yoki .gltf fayl tanlang. Eski to&apos;g&apos;on o&apos;rnini egallaydi va avtomatik poydevorga moslashadi.
          </p>
        </div>

        {/* Dam 3D Sub-Camera Angle Bar */}
        <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            <span>To&apos;g&apos;on Kamera Rakurslari</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {camViews.map((cv) => {
              const active = activeCameraPreset === cv.id;
              return (
                <button
                  key={cv.id}
                  type="button"
                  onClick={() => onFocusDamCamera(cv.id)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {cv.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Storage Capacity Gauge Card */}
        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
          <div className="flex justify-between items-center text-xs">
            <span className="font-semibold text-slate-300">Suv Ombori Sig&apos;imi (V / Vmax)</span>
            <span className="font-mono text-cyan-300 font-bold">
              {(telemetry.reservoirVolumeM3 / 1e6).toFixed(2)} Mm³ / 65.0 Mm³
            </span>
          </div>
          <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
            <div
              className={`h-full ${capacityBarColor} transition-all duration-300`}
              style={{ width: `${Math.min(100, capacityPct)}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] font-mono text-slate-400">
            <span>Satx: {telemetry.waterElevationM.toFixed(2)}m MSL</span>
            <span>Chuqurlik: {telemetry.waterDepthM.toFixed(1)}m</span>
            <span>Maydon: {(telemetry.surfaceAreaM2 / 1e6).toFixed(2)} km²</span>
          </div>
        </div>

        {/* Fluid Balance Telemetry Card */}
        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300 border-b border-slate-800 pb-2">
            <span className="flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              Oqim Balansi (dV/dt = Qin - Qout - Qloss)
            </span>
            <span
              className={`font-mono text-[11px] ${
                telemetry.netFlowM3s >= 0 ? 'text-cyan-400' : 'text-amber-400'
              }`}
            >
              Net: {telemetry.netFlowM3s >= 0 ? '+' : ''}
              {telemetry.netFlowM3s.toFixed(1)} m³/s
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
              <div className="text-[10px] text-slate-400">Jami Kiruvchi (Qin)</div>
              <div className="text-sm font-bold text-emerald-400">
                +{telemetry.qInflowTotalM3s.toFixed(0)} m³/s
              </div>
              <div className="text-[9px] text-slate-500">
                Irmoq: {telemetry.qTributaryM3s.toFixed(0)} | Yomg&apos;ir: {telemetry.qPrecipitationM3s.toFixed(0)}
              </div>
            </div>

            <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
              <div className="text-[10px] text-slate-400">Jami Chiqayotgan (Qout)</div>
              <div className="text-sm font-bold text-cyan-300">
                -{telemetry.qOutflowTotalM3s.toFixed(0)} m³/s
              </div>
              <div className="text-[9px] text-slate-500">
                Shlyuz: {telemetry.qSluiceM3s.toFixed(0)} | Tashlama: {telemetry.qSpillwayM3s.toFixed(0)}
              </div>
            </div>

            <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
              <div className="text-[10px] text-slate-400">Shlyuz Oqim Tezligi</div>
              <div className="text-sm font-bold text-slate-100">
                {telemetry.sluiceJetVelocityMps.toFixed(1)} m/s
              </div>
              <div className="text-[9px] text-slate-500">
                Gidravlik Bosim Boshi: {telemetry.hydraulicHeadM.toFixed(1)}m
              </div>
            </div>

            <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
              <div className="text-[10px] text-slate-400">To&apos;g&apos;on Bosim Kuchi (F_H)</div>
              <div className="text-sm font-bold text-amber-300">
                {telemetry.totalHorizontalThrustMN.toFixed(0)} MN
              </div>
              <div className="text-[9px] text-slate-500">
                Tub Bosimi: {telemetry.baseHydrostaticPressureKPa.toFixed(0)} kPa
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[11px] font-mono">
            <span className="text-slate-400">Mustahkamlik Koeffitsienti (FOS):</span>
            <span
              className={`font-bold ${
                telemetry.factorOfSafety > 2.0
                  ? 'text-emerald-400'
                  : telemetry.factorOfSafety > 1.2
                  ? 'text-amber-400'
                  : 'text-rose-400'
              }`}
            >
              {telemetry.factorOfSafety.toFixed(2)} ({telemetry.factorOfSafety > 1.5 ? 'Xavfsiz' : 'Xavfli'})
            </span>
          </div>

          {sim && (
            <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[11px] font-mono">
              <span className="text-slate-400">Quyi Daryo Tezligi (SAR Bog&apos;liq):</span>
              <span className="text-cyan-300 font-bold" data-testid="dam-coupled-river-speed">
                {sim.effectiveCurrentSpeedMps.toFixed(2)} m/s
              </span>
            </div>
          )}
        </div>

        {/* Interactive Hydraulic Controls Card */}
        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300 border-b border-slate-800 pb-2">
            <span className="flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              Gidravlik Boshqaruv Dastaklari
            </span>
            <button
              type="button"
              onClick={onResetDam}
              className="text-[10px] font-mono text-slate-400 hover:text-slate-100 flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Qayta O&apos;rnatish
            </button>
          </div>

          {/* Sluice Gate Opening */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1 text-slate-300">
                <Droplets className="w-3.5 h-3.5 text-emerald-400" />
                Pastki Shlyuz Darvozasi (Chute Portal)
              </span>
              <span className="font-mono text-emerald-300 font-bold">
                {inputs.sluiceGateOpenPct.toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={inputs.sluiceGateOpenPct}
              onChange={(e) =>
                onUpdateInputs({ sluiceGateOpenPct: parseFloat(e.target.value) })
              }
              className="w-full accent-emerald-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-0.5">
              <span>Yopiq (0%)</span>
              <span>Ishchi Holat (75%)</span>
              <span>To&apos;liq Ochiq (100%)</span>
            </div>
          </div>

          {/* Crest Spillway Radial Gates */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1 text-slate-300">
                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                Yuqori Radial Suv Tashlagich Darvozalari (3 Ta)
              </span>
              <span className="font-mono text-amber-300 font-bold">
                {inputs.spillwayGateOpenPct.toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={inputs.spillwayGateOpenPct}
              onChange={(e) =>
                onUpdateInputs({ spillwayGateOpenPct: parseFloat(e.target.value) })
              }
              className="w-full accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-0.5">
              <span>Yopiq (0%)</span>
              <span>Yarim Ochiq (50%)</span>
              <span>Favqulodda Ochiq (100%)</span>
            </div>
          </div>

          {/* Tributary Inflow Rate */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1 text-slate-300">
                <Waves className="w-3.5 h-3.5 text-cyan-400" />
                Yuqori Tog&apos; Irmog&apos;i Oqimi (Inflow)
              </span>
              <span className="font-mono text-cyan-300 font-bold">
                {inputs.tributaryInflowM3s.toFixed(0)} m³/s
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="2000"
              step="20"
              value={inputs.tributaryInflowM3s}
              onChange={(e) =>
                onUpdateInputs({ tributaryInflowM3s: parseFloat(e.target.value) })
              }
              className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-0.5">
              <span>0 (Quruq)</span>
              <span>420 (Normal)</span>
              <span>2,000 (Sel)</span>
            </div>
          </div>

          {/* Storm Rainfall */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1 text-slate-300">
                <CloudRain className="w-3.5 h-3.5 text-blue-400" />
                Hovuzdagi Kuchli Yomg&apos;ir (Storm Rainfall)
              </span>
              <span className="font-mono text-blue-300 font-bold">
                {inputs.rainIntensityMmH.toFixed(0)} mm/h
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="80"
              step="5"
              value={inputs.rainIntensityMmH}
              onChange={(e) =>
                onUpdateInputs({ rainIntensityMmH: parseFloat(e.target.value) })
              }
              className="w-full accent-blue-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-0.5">
              <span>0 (Ochiq)</span>
              <span>15 (Yomg&apos;ir)</span>
              <span>80 (Musson)</span>
            </div>
          </div>
        </div>

        {/* Quick Disaster & Operating Scenarios */}
        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-300">
            Tezkor Gidrologik Stsenariylar
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                onUpdateInputs({
                  tributaryInflowM3s: 420,
                  rainIntensityMmH: 15,
                  sluiceGateOpenPct: 75,
                  spillwayGateOpenPct: 0,
                })
              }
              className="p-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-left border border-slate-700/80 transition-colors"
            >
              <div className="font-semibold text-slate-200">Normal Holat</div>
              <div className="text-[10px] text-slate-400">420 m³/s, Shlyuz 75%</div>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateInputs({
                  tributaryInflowM3s: 1400,
                  rainIntensityMmH: 60,
                  sluiceGateOpenPct: 100,
                  spillwayGateOpenPct: 40,
                })
              }
              className="p-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-left border border-slate-700/80 transition-colors"
            >
              <div className="font-semibold text-amber-300">Musson Toshiqi</div>
              <div className="text-[10px] text-slate-400">Yuqori oqim va sel</div>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateInputs({
                  tributaryInflowM3s: 500,
                  rainIntensityMmH: 0,
                  sluiceGateOpenPct: 100,
                  spillwayGateOpenPct: 100,
                })
              }
              className="p-2 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-left border border-slate-700/80 transition-colors"
            >
              <div className="font-semibold text-cyan-300">To&apos;liq Chiqarish</div>
              <div className="text-[10px] text-slate-400">Barcha darvozalar 100%</div>
            </button>

            {onTriggerLandslide && (
              <button
                type="button"
                onClick={onTriggerLandslide}
                className="p-2 rounded-lg bg-rose-950/40 hover:bg-rose-900/50 text-left border border-rose-800/60 transition-colors"
              >
                <div className="font-semibold text-rose-300 flex items-center gap-1">
                  <Mountain className="w-3.5 h-3.5" />
                  Tog&apos; Ko&apos;chkisi
                </div>
                <div className="text-[10px] text-rose-400/80">To&apos;g&apos;ondan oshib tushish</div>
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
