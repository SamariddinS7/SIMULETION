'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Maximize2,
  Minimize2,
  ShieldAlert,
  ShieldCheck,
  Waves,
} from 'lucide-react';
import DamSimulationViewport from './DamSimulationViewport';
import DamControlDock from './DamControlDock';
import { useHydroStudioController } from '@/lib/hydro/useHydroStudioController';
import { UI_LANGUAGE_STORAGE_KEY } from '@/lib/i18n/ui';
import type { UiLanguage } from '@/lib/sim/types';

export default function DamSimulationApp() {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const controller = useHydroStudioController({
    initialPoolElevationM: 66.0,
    tributaryInflowM3s: 140.0,
  });

  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [uiLang, setUiLang] = useState<UiLanguage>('uz');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
        if (stored === 'en' || stored === 'uz') setUiLang(stored);
      } catch {
        // Ignore storage errors
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleLanguage = () => {
    setUiLang((prev) => {
      const next: UiLanguage = prev === 'uz' ? 'en' : 'uz';
      try {
        window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!mounted) return null;

  const { snapshot, hydroSim, running, speed, activeCamera, vizFlags, interactionMode } =
    controller;
  const legacy = snapshot.legacyTelemetry;

  const isUz = uiLang === 'uz';

  const statusConfig = {
    NOMINAL: {
      label: isUz ? 'NOMINAL HOVUZ' : 'NOMINAL POOL',
      badgeClass: 'bg-emerald-950/90 text-emerald-300 border-emerald-700/70',
      icon: <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />,
    },
    ELEVATED: {
      label: isUz ? "KO'TARILGAN SATX" : 'ELEVATED STORAGE',
      badgeClass: 'bg-blue-950/90 text-blue-300 border-blue-700/70',
      icon: <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />,
    },
    HIGH_SPILL: {
      label: isUz ? 'SUV TASHLAGICH FAOL' : 'SPILLWAY DISCHARGING',
      badgeClass: 'bg-cyan-950/90 text-cyan-300 border-cyan-700/70',
      icon: <Waves className="w-3.5 h-3.5 text-cyan-400" />,
    },
    WARNING_FLOOD: {
      label: isUz ? 'TOSHQIN XAVFI' : 'FLOOD SURGE WARNING',
      badgeClass: 'bg-amber-950/90 text-amber-300 border-amber-700/70',
      icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />,
    },
    CRITICAL_OVERTOPPING: {
      label: isUz ? 'XAVFLI OSHIB KETISH' : 'CRITICAL OVERTOPPING',
      badgeClass: 'bg-rose-950/95 text-rose-200 border-rose-600 font-bold',
      icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />,
    },
  }[snapshot.reservoir.structuralStatus];

  return (
    <div className="w-screen h-screen flex flex-col bg-[#07090e] text-slate-100 overflow-hidden font-sans">
      {!zenMode && (
        <header className="h-12 px-4 border-b border-slate-800/90 bg-[#0a0f1b] flex items-center justify-between gap-4 shrink-0 z-20">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-cyan-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                <Waves className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-xs font-bold tracking-wider uppercase text-slate-100">
                  {isUz
                    ? 'HydroTwin 2D SWE Gidrodinamika Studiyasi'
                    : 'HydroTwin 2D SWE Hydrodynamic Studio'}
                </h1>
                <p className="text-[10px] text-slate-400 font-mono hidden sm:block">
                  {isUz
                    ? `Konservativ FVM (${hydroSim.config.numericalScheme} / MUSCL / SSP-RK2) • Manning n • Audusse`
                    : `Conservative FVM (${hydroSim.config.numericalScheme} / MUSCL / SSP-RK2) • Manning n • Audusse Wet-Dry`}
                </p>
              </div>
            </div>

            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-semibold tracking-wide ${statusConfig.badgeClass}`}
            >
              {statusConfig.icon}
              <span>{statusConfig.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono">
            <div className="hidden md:flex items-center gap-2 border-r border-slate-800 pr-3">
              <span className="text-slate-400 text-[11px]">
                {isUz ? 'HOVUZ:' : 'POOL:'}
              </span>
              <span className="font-bold text-cyan-300">
                {snapshot.reservoir.meanPoolElevationM.toFixed(2)}m MSL
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2 border-r border-slate-800 pr-3">
              <span className="text-slate-400 text-[11px]">
                {isUz ? 'KIR/CHIQ:' : 'IN/OUT:'}
              </span>
              <span className="font-bold text-emerald-400">
                {(snapshot.tributaryInflowM3s + snapshot.precipitationQ_m3s).toFixed(0)} /{' '}
                {snapshot.outflowTotalM3s.toFixed(0)} m³/s
              </span>
            </div>

            <div className="hidden xl:flex items-center gap-2 border-r border-slate-800 pr-3">
              <span className="text-slate-400 text-[11px]">
                {isUz ? 'MASSA XAT.:' : 'MASS ERR:'}
              </span>
              <span className="font-bold text-emerald-300">
                {snapshot.massBalance.relativeErrorPct.toFixed(4)}%
              </span>
            </div>

            <button
              type="button"
              onClick={toggleLanguage}
              aria-label={
                isUz ? 'Switch language to English' : "Tilni o'zbekchaga o'zgartirish"
              }
              className="px-2 py-1 text-[11px] font-mono font-semibold rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 transition-colors"
            >
              {isUz ? 'UZ' : 'EN'}
            </button>

            <button
              type="button"
              onClick={() => setZenMode((z) => !z)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors"
              title={isUz ? "To'liq ekran rejimi" : 'Toggle Fullscreen Zen Mode'}
              aria-label={isUz ? "To'liq ekran rejimi" : 'Toggle zen mode'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>
      )}

      <main className="flex-1 relative w-full h-full overflow-hidden">
        <DamSimulationViewport
          telemetry={legacy}
          inputs={{
            tributaryInflowM3s: snapshot.tributaryInflowM3s,
            rainIntensityMmH: hydroSim.environment.rainfallMmH,
            catchmentAreaKm2: 320.0,
            sluiceGateOpenPct:
              snapshot.gates.find((g) => g.kind === 'low_level_sluice')?.currentOpeningPct ?? 0,
            spillwayGateOpenPct:
              snapshot.gates.find((g) => g.kind === 'spillway_radial')?.currentOpeningPct ?? 0,
            evaporationRateMmD: hydroSim.environment.evaporationMmDay,
          }}
          activeCamera={activeCamera}
          hydroSim={hydroSim}
          running={running}
          speed={speed}
          vizFlags={vizFlags}
          interactionMode={interactionMode}
          onStepSnapshot={controller.handleStepSnapshot}
          onPlaceGauge={controller.handlePlaceGauge}
          onPlaceTransect={controller.handlePlaceTransect}
          onEngineResolved={controller.handleEngineResolved}
          canvasRefOut={controller.canvasRef}
          stepTriggerToken={controller.stepTriggerToken}
        />

        {zenMode && (
          <button
            type="button"
            onClick={() => setZenMode(false)}
            className="absolute top-4 right-4 z-40 p-2 rounded-lg bg-slate-900/90 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shadow-xl"
            title={isUz ? "To'liq ekrandan chiqish" : 'Exit Zen Mode'}
            aria-label={isUz ? "To'liq ekrandan chiqish" : 'Exit zen mode'}
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        )}

        {!zenMode && (
          <DamControlDock
            controller={controller}
            collapsed={dockCollapsed}
            onToggleCollapse={() => setDockCollapsed((c) => !c)}
            uiLang={uiLang}
          />
        )}
      </main>
    </div>
  );
}
