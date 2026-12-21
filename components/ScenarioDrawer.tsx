'use client';

import React, { useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { createDefaultConfig, SCENARIOS } from '@/lib/sim/scenarios';
import { UI_STRINGS } from '@/lib/i18n/ui';
import { MissionConfig, ScenarioId, UiLanguage } from '@/lib/sim/types';

interface ScenarioDrawerProps {
  open: boolean;
  onClose: () => void;
  activeConfig: MissionConfig;
  onApplyConfig: (config: MissionConfig) => void;
  uiLang?: UiLanguage;
}

export default function ScenarioDrawer({
  open,
  onClose,
  activeConfig,
  onApplyConfig,
  uiLang = 'uz',
}: ScenarioDrawerProps) {
  const [draft, setDraft] = useState<MissionConfig>(activeConfig);
  const t = UI_STRINGS[uiLang];
  const isUz = uiLang === 'uz';

  if (!open) return null;

  const scenario = SCENARIOS[draft.scenarioId];

  const handleScenarioChange = (id: ScenarioId) => {
    const defaults = createDefaultConfig(id, draft.seed);
    setDraft(defaults);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApplyConfig(draft);
  };

  return (
    <aside
      aria-label="Scenario and Hydrodynamics Configuration"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[440px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {t.scenarioTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {t.scenarioSubtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Scenario Drawer"
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Scenario Picker */}
        <section className="space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            {t.scenarioOperatingLabel}
          </label>
          <div className="space-y-2">
            {(Object.keys(SCENARIOS) as ScenarioId[]).map((id) => {
              const sc = SCENARIOS[id];
              const selected = draft.scenarioId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleScenarioChange(id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    selected
                      ? 'border-cyan-500 bg-cyan-950/25'
                      : 'border-slate-800 bg-[#07090E] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100">{sc.name}</span>
                    <span className="font-mono text-[11px] text-cyan-400">
                      {sc.fidelityLevel}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {sc.region} · {sc.hazardType}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed pt-1">
            {scenario.summary}
          </p>
        </section>

        {/* Seed & Reproducibility */}
        <section className="space-y-2">
          <label
            htmlFor="sim-seed-input"
            className="block text-xs font-medium text-slate-300"
          >
            {t.scenarioSeedLabel}
          </label>
          <input
            id="sim-seed-input"
            type="number"
            value={draft.seed}
            onChange={(e) =>
              setDraft({ ...draft, seed: Number(e.target.value) || 1 })
            }
            className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
          />
        </section>

        {/* Hydrodynamics & Weather Sliders */}
        <section className="space-y-3">
          <h3 className="text-xs font-medium text-slate-300">
            {isUz ? 'Gidrodinamika va Muhit Omillari' : 'Hydrodynamics & Environmental Disturbances'}
          </h3>
          <SliderControl
            id="slider-current"
            label={isUz ? 'Daryo oqim tezligi' : 'River Current Velocity'}
            value={draft.currentSpeedMps}
            unit="m/s"
            min={0.5}
            max={5.5}
            step={0.1}
            onChange={(v) => setDraft({ ...draft, currentSpeedMps: v })}
          />
          <SliderControl
            id="slider-obstacles"
            label={isUz ? "Daryo to'siqlari (g'o'la va tosh)" : 'River Obstacles (Trunks & Rocks)'}
            value={draft.obstacleCount ?? scenario.obstacles.length}
            unit={isUz ? 'dona' : 'pcs'}
            min={0}
            max={12}
            step={1}
            digits={0}
            onChange={(v) => setDraft({ ...draft, obstacleCount: Math.round(v) })}
          />
          <SliderControl
            id="slider-wind"
            label={isUz ? 'Shamol va shiddat tezligi' : 'Wind & Gust Speed'}
            value={draft.windSpeedMps}
            unit="m/s"
            min={0}
            max={12}
            step={0.2}
            onChange={(v) => setDraft({ ...draft, windSpeedMps: v })}
          />
          <SliderControl
            id="slider-glare"
            label={isUz ? 'Suv yuzasi yaltiroqligi' : 'Surface Sun Glare'}
            value={draft.sunGlare}
            unit="idx"
            min={0}
            max={0.95}
            step={0.05}
            onChange={(v) => setDraft({ ...draft, sunGlare: v })}
          />
          <SliderControl
            id="slider-fatigue"
            label={isUz ? 'Inson charchash tezligi' : 'Human Fatigue Progression Rate'}
            value={draft.fatigueRate}
            unit="x"
            min={0.5}
            max={2.2}
            step={0.1}
            onChange={(v) => setDraft({ ...draft, fatigueRate: v })}
          />
          <SliderControl
            id="slider-margin"
            label={isUz ? "USV to'siq xavfsizlik masofasi" : 'USV Obstacle Safety Margin'}
            value={draft.safetyMarginM}
            unit="m"
            min={1.5}
            max={6.0}
            step={0.5}
            onChange={(v) => setDraft({ ...draft, safetyMarginM: v })}
          />
        </section>

        {/* Human Initial Location / Entire Watershed Drop Zone */}
        <section className="space-y-2">
          <label htmlFor="human-spawn-zone" className="block text-xs font-medium text-slate-300">
            {isUz
              ? "Suvdagi odamning boshlang'ich joylashuvi (Butun hudud)"
              : 'Initial Survivor Spawn Zone (Full Basin)'}
          </label>
          <select
            id="human-spawn-zone"
            value={draft.humanSpawnZone ?? 'sar_center'}
            onChange={(e) =>
              setDraft({
                ...draft,
                humanSpawnZone: e.target.value as
                  | 'sar_center'
                  | 'upstream_gorge'
                  | 'lower_valley'
                  | 'delta_coast'
                  | 'open_sea',
                customHumanStart: undefined,
              })
            }
            className="w-full px-3 py-2 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            <option value="sar_center">
              {isUz ? 'SAR daryo sektori (Standart, x ≈ 14 m)' : 'SAR River Sector (Default, x ≈ 14 m)'}
            </option>
            <option value="upstream_gorge">
              {isUz ? "Yuqori tog' darasi (To'g'on osti, x ≈ -1200 m)" : 'Upstream Gorge (Below Dam, x ≈ -1200 m)'}
            </option>
            <option value="lower_valley">
              {isUz ? 'Quyi daryo vodiysi (x ≈ +320 m)' : 'Lower River Valley (x ≈ +320 m)'}
            </option>
            <option value="delta_coast">
              {isUz ? 'Daryo–Dengiz quyilishi / Delta (x ≈ +820 m)' : 'River–Sea Estuary / Delta (x ≈ +820 m)'}
            </option>
            <option value="open_sea">
              {isUz ? 'Ochiq dengiz / Orol kanali (x ≈ +1150 m)' : 'Open Sea / Island Channel (x ≈ +1150 m)'}
            </option>
          </select>
          <p className="text-[11px] text-slate-400">
            {isUz
              ? "Odam daryoning har qanday qismida bo'lsa, oqim uni butun havza bo'ylab to'g'on ostidan to dengizgacha olib boradi."
              : 'Wherever the survivor enters the river, currents can carry them from below the dam out to open sea.'}
          </p>
        </section>

        {/* Fault & Sensor Toggles */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-medium text-slate-300">
            {isUz ? 'Sensor va Nosozlik Sharoitlari' : 'Sensor & Robustness Conditions'}
          </h3>
          <ToggleRow
            id="toggle-person"
            label={isUz ? 'Suvda simulyatsiya qilingan odam mavjud' : 'Simulated Person Present in Water'}
            checked={draft.personPresent}
            onChange={(v) => setDraft({ ...draft, personPresent: v })}
          />
          <ToggleRow
            id="toggle-range"
            label={isUz ? 'Lazer masofa o‘lchagich faol (Monokulyar o‘rniga)' : 'Laser Rangefinder Available (vs. Monocular Only)'}
            checked={draft.rangeSensorAvailable}
            onChange={(v) => setDraft({ ...draft, rangeSensorAvailable: v })}
          />
          <ToggleRow
            id="toggle-comms"
            label={isUz ? 'T+16s da 5 soniyalik aloqa uzilishini kiritish' : 'Inject 5s Comms Outage at T+16s'}
            checked={draft.commsDropEnabled}
            onChange={(v) => setDraft({ ...draft, commsDropEnabled: v })}
          />
        </section>

        <div className="pt-2 flex items-center gap-3">
          <button
            type="submit"
            className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors"
          >
            {isUz ? "Qo'llash va qayta boshlash" : 'Apply & Reset Simulation'}
          </button>
          <button
            type="button"
            onClick={() => setDraft(createDefaultConfig(draft.scenarioId, 20261208))}
            aria-label={isUz ? 'Standart sozlamalarga qaytarish' : 'Restore Scenario Defaults'}
            className="p-2.5 rounded-lg border border-slate-700 text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}

function SliderControl({
  id,
  label,
  value,
  unit,
  min,
  max,
  step,
  digits = 2,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  digits?: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="text-slate-300">
          {label}
        </label>
        <span className="font-mono tabular-nums text-cyan-300">
          {value.toFixed(digits)} {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-cyan-500 cursor-pointer"
      />
    </div>
  );
}

function ToggleRow({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex items-center justify-between p-2.5 rounded-lg border border-slate-800 bg-[#07090E] cursor-pointer hover:border-slate-700"
    >
      <span className="text-xs text-slate-300">{label}</span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-cyan-500 rounded"
      />
    </label>
  );
}
