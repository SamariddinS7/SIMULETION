'use client';

import React from 'react';
import { X, ShieldAlert, Timer, TrendingUp, Users, Activity } from 'lucide-react';
import { computeMissionMetrics } from '@/lib/sim/engine';
import type { SimulationState, UiLanguage } from '@/lib/sim/types';

interface FloodForecastDrawerProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  uiLang?: UiLanguage;
}

export default function FloodForecastDrawer({
  open,
  onClose,
  sim,
  uiLang = 'uz',
}: FloodForecastDrawerProps) {
  if (!open) return null;

  const isUz = uiLang === 'uz';
  const metrics = computeMissionMetrics(sim);

  const discharge = sim.effectiveCurrentSpeedMps * 280;
  const floodRise = sim.landslide.floodWaterRiseM;
  const riskIndex = Math.min(100, Math.round(discharge / 12 + floodRise * 25));
  const bridgeEtaMin = Math.max(1.2, Number((18.5 - sim.effectiveCurrentSpeedMps * 2.2).toFixed(1)));
  const resortEtaMin = Math.max(0.5, Number((12.0 - sim.effectiveCurrentSpeedMps * 1.8).toFixed(1)));
  const townEtaMin = Math.max(3.0, Number((26.0 - sim.effectiveCurrentSpeedMps * 3.1).toFixed(1)));

  const evacProgress = sim.manualEvacuation ? 88 : 34;

  return (
    <aside
      aria-label="Flood Forecasting and Evacuation Timeline"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[480px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden shadow-2xl"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#07090E]">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {isUz ? 'Suv Toshqini Prognozi & Evakuatsiya' : 'Flood Forecast & Evacuation'}
          </h2>
          <p className="text-xs text-slate-400">
            {isUz
              ? 'Real vaqtli ETA va risk tahlili'
              : 'Real-time arrival ETA and risk modeling'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Forecast Drawer"
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Risk Index Summary Card */}
        <div className="p-4 rounded-xl border border-slate-800 bg-[#07090E] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              {isUz ? 'Umumiy Toshqin Xavf Indeksi' : 'Composite Flood Risk Index'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                riskIndex >= 70
                  ? 'bg-rose-950 text-rose-300 border border-rose-500/50'
                  : riskIndex >= 40
                    ? 'bg-amber-950 text-amber-300 border border-amber-500/50'
                    : 'bg-emerald-950 text-emerald-300 border border-emerald-500/50'
              }`}
            >
              {riskIndex} / 100
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                riskIndex >= 70 ? 'bg-rose-500' : riskIndex >= 40 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${riskIndex}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
            <div className="p-2.5 rounded-lg bg-[#0B0E17] border border-slate-800">
              <span className="text-slate-400 block text-[11px]">{isUz ? 'Oqim Sarfi' : 'Discharge'}</span>
              <span className="font-mono text-cyan-300 font-semibold">{Math.round(discharge)} m³/s</span>
            </div>
            <div className="p-2.5 rounded-lg bg-[#0B0E17] border border-slate-800">
              <span className="text-slate-400 block text-[11px]">{isUz ? 'Suv Ko‘tarilishi' : 'Water Rise'}</span>
              <span className="font-mono text-amber-300 font-semibold">+{floodRise.toFixed(2)}m</span>
            </div>
          </div>
        </div>

        {/* Landmark ETA Table */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-cyan-400" />
            <span>{isUz ? 'Kritik Hududlarga Yetib Kelish vaqti (ETA)' : 'Landmark Arrival Timelines (ETA)'}</span>
          </h3>
          <div className="rounded-xl border border-slate-800 overflow-hidden bg-[#07090E]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0E17] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 font-medium">{isUz ? 'Hudud' : 'Landmark'}</th>
                  <th className="py-2.5 px-3 font-medium">{isUz ? 'ETA' : 'ETA'}</th>
                  <th className="py-2.5 px-3 font-medium">{isUz ? 'Xavf Darajasi' : 'Severity'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-[11px]">
                <tr>
                  <td className="py-2.5 px-3 font-medium text-slate-200">
                    {isUz ? 'Sohil kurort zonasi' : 'Coastal Resort'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-cyan-300">~{resortEtaMin} min</td>
                  <td className="py-2.5 px-3 text-amber-300">{isUz ? 'O‘rta' : 'Moderate'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-medium text-slate-200">
                    {isUz ? 'Vodiy Ko‘prigi kesishuvi' : 'Valley Bridge'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-cyan-300">~{bridgeEtaMin} min</td>
                  <td className="py-2.5 px-3 text-rose-300">{isUz ? 'Yuqori' : 'High'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-medium text-slate-200">
                    {isUz ? 'Shimoliy/Janubiy shaharlar' : 'Foothill Towns'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-cyan-300">~{townEtaMin} min</td>
                  <td className="py-2.5 px-3 text-emerald-300">{isUz ? 'Past' : 'Low'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Evacuation Timeline & Clearance */}
        <div className="p-4 rounded-xl border border-slate-800 bg-[#07090E] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-400" />
              <span>{isUz ? 'Evakuatsiya Jarayoni' : 'Evacuation Progress'}</span>
            </span>
            <span className="font-mono text-xs text-amber-300 font-bold">{evacProgress}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-500 transition-all duration-300"
              style={{ width: `${evacProgress}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-400">
            {sim.manualEvacuation
              ? (isUz ? 'Qo‘lda evakuatsiya rejimi faol. Fuqarolar xavfsiz hududga harakatlanmoqda.' : 'Manual evacuation active. Citizens moving to high-ground shelters.')
              : (isUz ? 'Avtomatik kuzatuv. Favqulodda vaziyatda evakuatsiyani yoqing.' : 'Standard monitoring. Activate evacuation manual override if needed.')}
          </p>
        </div>
      </div>
    </aside>
  );
}
