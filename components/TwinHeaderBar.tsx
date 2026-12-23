'use client';

import React from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { UiLanguage } from '@/lib/sim/types';
import { UI_STRINGS } from '@/lib/i18n/ui';

export type TwinDrawerId =
  | 'none'
  | 'telemetry'
  | 'scenario'
  | 'gemini'
  | 'library'
  | 'validation'
  | 'botany'
  | 'dam'
  | 'forecast';

interface TwinHeaderBarProps {
  activeDrawer: TwinDrawerId;
  onToggleDrawer: (id: Exclude<TwinDrawerId, 'none'>) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  uiLang: UiLanguage;
  onToggleLanguage: () => void;
  running: boolean;
  phase: string;
  timeS: number;
  onToggleMission: () => void;
}

export default function TwinHeaderBar({
  activeDrawer,
  onToggleDrawer,
  audioEnabled,
  onToggleAudio,
  uiLang,
  onToggleLanguage,
  running,
  phase,
  timeS,
  onToggleMission,
}: TwinHeaderBarProps) {
  const t = UI_STRINGS[uiLang];
  const isUz = uiLang === 'uz';
  const navItems = [
    ['telemetry', t.navTelemetry],
    ['dam', t.navDam],
    ['forecast', isUz ? 'Prognoz' : 'Forecast'],
    ['library', t.navLibrary],
    ['scenario', t.navScenario],
    ['gemini', t.navAi],
    ['validation', t.navValidation],
    ['botany', t.navBotany],
  ] as const;

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-20 h-14 px-5 flex items-center justify-between gap-4 lg:gap-6 bg-[#0B0E17]/95 border-b border-slate-800">
        <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          HydroTwin SAR
        </span>

        {/* Expanded all-item navigation bar (no overflow menu) */}
        <nav
          aria-label="Workspace Panels"
          className="hidden md:flex items-center gap-3.5 lg:gap-5 text-xs font-medium overflow-x-auto"
        >
          {navItems.map(([id, label]) => {
            const active = activeDrawer === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onToggleDrawer(id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="audio-toggle"
            aria-pressed={audioEnabled}
            onClick={onToggleAudio}
            aria-label={audioEnabled ? t.soundOn : t.soundOff}
            title={audioEnabled ? t.soundOn : t.soundOff}
            className={`p-2 rounded-lg border transition-colors shrink-0 ${
              audioEnabled
                ? 'border-cyan-500/60 bg-cyan-950/35 text-cyan-200 hover:bg-cyan-900/40'
                : 'border-slate-700 bg-[#07090E] text-slate-400 hover:text-slate-100'
            }`}
          >
            {audioEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            data-testid="language-toggle"
            onClick={onToggleLanguage}
            aria-label={
              uiLang === 'uz'
                ? 'Switch language to English'
                : "Tilni o'zbekchaga o'zgartirish"
            }
            className="px-2.5 py-2 text-[11px] font-mono font-semibold rounded-lg border border-slate-700 bg-[#07090E] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
          >
            {uiLang === 'uz' ? 'UZ' : 'EN'}
          </button>
          <button
            type="button"
            onClick={onToggleMission}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
          >
            {running ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>{t.pauseMission}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>
                  {phase === 'rescue_complete'
                    ? t.restartMission
                    : timeS > 0
                      ? t.resumeMission
                      : t.launchMission}
                </span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Drawer Quick Switcher */}
      <div className="fixed top-16 left-3 right-3 z-10 flex md:hidden items-center justify-between gap-1.5">
        {navItems.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onToggleDrawer(id)}
            className={`flex-1 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap truncate ${
              activeDrawer === id
                ? 'bg-slate-800 border-cyan-500 text-cyan-200'
                : 'bg-[#0B0E17]/95 border-slate-800 text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
