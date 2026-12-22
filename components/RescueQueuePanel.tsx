'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Crosshair,
  LifeBuoy,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import {
  computeSurvivorTriageScore,
  getSurvivorTriageTier,
} from '@/lib/sim/engine';
import {
  HumanAgentState,
  Obstacle,
  SimulationState,
  UiLanguage,
} from '@/lib/sim/types';

interface RescueQueuePanelProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  uiLang: UiLanguage;
  onPromoteSurvivor: (id: string) => void;
  onRemoveSurvivor: (id: string) => void;
  onSpawnDemoWave: () => void;
  onFocusWorld: (x: number, z: number) => void;
  onUndoHazard: () => void;
  onClearUserHazards: () => void;
  onRemoveHazard: (obstacleId: string) => void;
  onActivateSurvivorTool: () => void;
  onActivateHazardTool: () => void;
  hazardKind: 'debris' | 'rock';
  onChangeHazardKind: (kind: 'debris' | 'rock') => void;
}

export default function RescueQueuePanel({
  open,
  onClose,
  sim,
  uiLang,
  onPromoteSurvivor,
  onRemoveSurvivor,
  onSpawnDemoWave,
  onFocusWorld,
  onUndoHazard,
  onClearUserHazards,
  onRemoveHazard,
  onActivateSurvivorTool,
  onActivateHazardTool,
  hazardKind,
  onChangeHazardKind,
}: RescueQueuePanelProps) {
  const [tab, setTab] = useState<'queue' | 'hazards'>('queue');
  const [priorityFilter, setPriorityFilter] = useState<
    'all' | 'critical' | 'high' | 'moderate'
  >('all');
  const [sortBy, setSortBy] = useState<'urgency' | 'distance' | 'fatigue'>('urgency');
  if (!open) return null;

  const isUz = uiLang === 'uz';
  const distanceToUsv = (h: HumanAgentState) =>
    Math.hypot(h.x - sim.usv.x, h.z - sim.usv.z);
  const tierCounts = sim.rescueQueue.reduce(
    (acc, h) => {
      const tier = getSurvivorTriageTier(h);
      acc[tier] += 1;
      return acc;
    },
    { critical: 0, high: 0, moderate: 0 }
  );
  const filteredQueue = sim.rescueQueue
    .map((h, originalIdx) => ({
      h,
      originalIdx,
      tier: getSurvivorTriageTier(h),
      score: computeSurvivorTriageScore(h),
      distanceM: distanceToUsv(h),
    }))
    .filter((entry) => priorityFilter === 'all' || entry.tier === priorityFilter)
    .sort((a, b) => {
      if (sortBy === 'distance') return a.distanceM - b.distanceM;
      if (sortBy === 'fatigue') return b.h.fatigue - a.h.fatigue;
      return b.score - a.score;
    });
  const sortCaption =
    sortBy === 'distance'
      ? isUz
        ? 'Kutayotganlar (masofa bo‘yicha)'
        : 'Queued (nearest to USV)'
      : sortBy === 'fatigue'
        ? isUz
          ? 'Kutayotganlar (charchoq bo‘yicha)'
          : 'Queued (highest fatigue)'
        : isUz
          ? 'Kutayotganlar (ustuvorlik bo‘yicha)'
          : 'Queued (by triage urgency)';
  const userHazards: Obstacle[] = sim.scenario.obstacles.filter((o) =>
    o.id.startsWith('obs-user-')
  );
  const dynamicLandslideHazards: Obstacle[] = sim.scenario.obstacles.filter((o) =>
    o.id.startsWith('obs-landslide-')
  );

  const tierLabel = (h: HumanAgentState) => {
    const tier = getSurvivorTriageTier(h);
    if (tier === 'critical') {
      return {
        text: isUz ? 'Kritik' : 'Critical',
        cls: 'text-rose-300 border-rose-500/45 bg-rose-950/30',
      };
    }
    if (tier === 'high') {
      return {
        text: isUz ? 'Shoshilinch' : 'Urgent',
        cls: 'text-amber-300 border-amber-500/45 bg-amber-950/25',
      };
    }
    return {
      text: isUz ? 'Barqaror' : 'Stable',
      cls: 'text-cyan-300 border-cyan-500/40 bg-cyan-950/25',
    };
  };

  return (
    <aside
      aria-label={isUz ? 'Qutqaruv navbati va to‘siqlar' : 'Rescue Queue and Hazards'}
      data-testid="rescue-queue-panel"
      className="fixed top-18 right-4 z-30 w-[min(340px,calc(100vw-24px))] max-h-[calc(100vh-140px)] flex flex-col rounded-xl bg-[#0B0E17]/96 border border-slate-800 shadow-2xl overflow-hidden text-xs"
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 bg-[#07090E] shrink-0">
        <div className="flex items-center gap-2 font-semibold text-slate-100">
          {tab === 'queue' ? (
            <Users className="w-4 h-4 text-amber-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-cyan-400" />
          )}
          <span>
            {tab === 'queue'
              ? isUz
                ? 'Qutqaruv Navbati'
                : 'Rescue Queue'
              : isUz
                ? "To'siqlar Boshqaruvi"
                : 'Hazard Manager'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isUz ? 'Yopish' : 'Close'}
          className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode Switch Tabs */}
      <div className="grid grid-cols-2 gap-1 p-2 border-b border-slate-800 bg-[#07090E] shrink-0">
        <button
          type="button"
          onClick={() => setTab('queue')}
          className={`py-1.5 rounded-md font-medium transition-colors ${
            tab === 'queue'
              ? 'bg-slate-800 text-amber-300'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {isUz ? 'Odamlar' : 'Survivors'} ({sim.rescueQueue.length + (sim.human.present ? 1 : 0)})
        </button>
        <button
          type="button"
          onClick={() => setTab('hazards')}
          className={`py-1.5 rounded-md font-medium transition-colors ${
            tab === 'hazards'
              ? 'bg-slate-800 text-cyan-300'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {isUz ? "To'siqlar" : 'Hazards'} ({sim.scenario.obstacles.length})
        </button>
      </div>

      {tab === 'queue' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="spawn-demo-wave-btn"
              onClick={onSpawnDemoWave}
              className="py-1.5 px-2.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30 font-medium transition-colors"
            >
              {isUz ? '+ 3 kishilik to‘lqin' : '+ Demo Wave (3)'}
            </button>
            <button
              type="button"
              onClick={onActivateSurvivorTool}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:border-cyan-500/60 font-medium transition-colors"
            >
              <Crosshair className="w-3 h-3" />
              <span>{isUz ? 'Suvga qo‘shish' : 'Click to Drop'}</span>
            </button>
          </div>

          {/* Primary Active Target */}
          {sim.human.present && (
            <div className="p-2.5 rounded-lg border border-cyan-500/40 bg-cyan-950/20 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-200">
                  <LifeBuoy className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{sim.human.label ?? 'SAR-01'}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                    {isUz ? 'FAOL' : 'ACTIVE'}
                  </span>
                </div>
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${tierLabel(sim.human).cls}`}>
                  {tierLabel(sim.human).text}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                <span>
                  ({sim.human.x.toFixed(0)}m, {sim.human.z.toFixed(0)}m)
                </span>
                <span>
                  {isUz ? 'Charchoq' : 'Fatigue'}: {Math.round(sim.human.fatigue * 100)}%
                </span>
              </div>
            </div>
          )}

          {/* Priority Filter Strip */}
          <div
            role="group"
            aria-label={isUz ? 'Ustuvorlik filtri' : 'Priority filter'}
            data-testid="rescue-priority-filters"
            className="grid grid-cols-4 gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800"
          >
            {(
              [
                {
                  id: 'all',
                  label: isUz ? 'Barchasi' : 'All',
                  count: sim.rescueQueue.length,
                  activeCls: 'bg-slate-800 text-slate-100 border-slate-600',
                },
                {
                  id: 'critical',
                  label: isUz ? 'Kritik' : 'Critical',
                  count: tierCounts.critical,
                  activeCls: 'bg-rose-950/60 text-rose-200 border-rose-500/50',
                },
                {
                  id: 'high',
                  label: isUz ? 'Shoshilinch' : 'Urgent',
                  count: tierCounts.high,
                  activeCls: 'bg-amber-950/60 text-amber-200 border-amber-500/50',
                },
                {
                  id: 'moderate',
                  label: isUz ? 'Barqaror' : 'Stable',
                  count: tierCounts.moderate,
                  activeCls: 'bg-cyan-950/60 text-cyan-200 border-cyan-500/50',
                },
              ] as const
            ).map((opt) => {
              const active = priorityFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`priority-filter-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setPriorityFilter(opt.id)}
                  className={`px-1 py-1 rounded text-[10px] font-medium border transition-colors truncate tabular-nums ${
                    active
                      ? opt.activeCls
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                  }`}
                >
                  {opt.label} ({opt.count})
                </button>
              );
            })}
          </div>

          {/* Sort Controls */}
          <div
            role="group"
            aria-label={isUz ? 'Saralash tartibi' : 'Sort order'}
            data-testid="rescue-sort-controls"
            className="flex items-center justify-between gap-1.5"
          >
            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 shrink-0">
              <ArrowUpDown className="w-3 h-3" />
              <span>{isUz ? 'Tartib:' : 'Sort:'}</span>
            </span>
            <div className="grid grid-cols-3 gap-1 flex-1 bg-[#07090E] p-0.5 rounded-md border border-slate-800">
              {(
                [
                  { id: 'urgency', label: isUz ? 'Ustuvorlik' : 'Urgency' },
                  { id: 'distance', label: isUz ? 'Masofa' : 'Distance' },
                  { id: 'fatigue', label: isUz ? 'Charchoq' : 'Fatigue' },
                ] as const
              ).map((opt) => {
                const active = sortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`sort-mode-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setSortBy(opt.id)}
                    className={`px-1 py-0.5 rounded text-[10px] font-medium transition-colors truncate ${
                      active
                        ? 'bg-slate-800 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Waiting Queue */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{sortCaption}</span>
              <span className="font-mono text-emerald-300">
                {isUz ? 'Qutqarilgan' : 'Rescued'}: {sim.rescuedSurvivors.length}
              </span>
            </div>

            {sim.rescueQueue.length === 0 ? (
              <div className="p-3 rounded-lg border border-dashed border-slate-800 text-center text-[11px] text-slate-500">
                {isUz
                  ? 'Navbat bo‘sh. Yuqoridagi tugma yoki "Odam +" vositasi orqali odam qo‘shing.'
                  : 'Queue empty. Use Demo Wave or the Survivor + tool to add targets.'}
              </div>
            ) : filteredQueue.length === 0 ? (
              <div className="p-3 rounded-lg border border-dashed border-slate-800 text-center text-[11px] text-slate-400 space-y-1.5">
                <div>
                  {isUz
                    ? 'Tanlangan ustuvorlik darajasida kutayotganlar yo‘q.'
                    : 'No queued survivors match this priority filter.'}
                </div>
                <button
                  type="button"
                  onClick={() => setPriorityFilter('all')}
                  className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 hover:bg-slate-700 font-medium"
                >
                  {isUz ? 'Barchasini ko‘rsatish' : 'Show All'}
                </button>
              </div>
            ) : (
              filteredQueue.map(({ h, originalIdx, score, distanceM }) => {
                const tInfo = tierLabel(h);
                return (
                  <div
                    key={h.id}
                    data-testid={`queued-survivor-${h.id}`}
                    className="p-2.5 rounded-lg border border-slate-800 bg-[#07090E] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-medium text-slate-100">
                        <span className="text-[10px] font-mono text-amber-300">
                          Q{originalIdx + 1}
                        </span>
                        <span>{h.label ?? h.id}</span>
                      </div>
                      <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${tInfo.cls}`}>
                        {tInfo.text} ({score.toFixed(1)})
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>
                        {distanceM.toFixed(0)}m · {Math.round(h.fatigue * 100)}%
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onFocusWorld(h.x, h.z)}
                          className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:text-cyan-300"
                        >
                          {isUz ? 'Ko‘rish' : 'View'}
                        </button>
                        <button
                          type="button"
                          data-testid={`promote-survivor-${h.id}`}
                          onClick={() => onPromoteSurvivor(h.id)}
                          className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 hover:bg-amber-500/35"
                        >
                          {isUz ? 'Ustuvor' : 'Prioritize'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveSurvivor(h.id)}
                          aria-label={isUz ? 'Olib tashlash' : 'Remove'}
                          className="p-0.5 rounded bg-slate-800 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {/* Drop Kind Switcher + Undo / Clear */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800">
              {(['debris', 'rock'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onChangeHazardKind(k)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    hazardKind === k
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {k === 'debris'
                    ? isUz
                      ? 'Yog‘och'
                      : 'Debris'
                    : isUz
                      ? 'Tosh'
                      : 'Rock'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onActivateHazardTool}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:border-cyan-500/60 font-medium"
            >
              <Crosshair className="w-3 h-3" />
              <span>{isUz ? 'Qo‘yish' : 'Drop'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="undo-hazard-btn"
              disabled={userHazards.length === 0}
              onClick={onUndoHazard}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border border-slate-700 bg-[#07090E] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isUz ? 'Bekor qilish' : 'Undo Last'}</span>
            </button>
            <button
              type="button"
              data-testid="clear-hazards-btn"
              disabled={userHazards.length === 0}
              onClick={onClearUserHazards}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border border-rose-500/40 bg-rose-950/20 text-rose-200 hover:bg-rose-950/40 disabled:opacity-40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {isUz ? 'Tozalash' : 'Clear'} ({userHazards.length})
              </span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-400">
              {isUz ? "Qo'shilgan va ko'chki to'siqlari" : 'Dropped & landslide hazards'}
            </div>
            {[...userHazards, ...dynamicLandslideHazards].length === 0 ? (
              <div className="p-3 rounded-lg border border-dashed border-slate-800 text-center text-[11px] text-slate-500">
                {isUz
                  ? "Hozircha foydalanuvchi qo'shgan to'siq yo'q."
                  : 'No user-dropped or landslide hazards yet.'}
              </div>
            ) : (
              [...userHazards, ...dynamicLandslideHazards].map((obs) => (
                <div
                  key={obs.id}
                  data-testid={`hazard-row-${obs.id}`}
                  className="p-2 rounded-lg border border-slate-800 bg-[#07090E] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{obs.label}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {obs.kind} · ({obs.x.toFixed(0)}m, {obs.z.toFixed(0)}m)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onFocusWorld(obs.x, obs.z)}
                      className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-200 hover:text-cyan-300"
                    >
                      {isUz ? 'Ko‘rish' : 'View'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveHazard(obs.id)}
                      aria-label={isUz ? "To'siqni o'chirish" : 'Delete hazard'}
                      className="p-1 rounded bg-slate-800 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
