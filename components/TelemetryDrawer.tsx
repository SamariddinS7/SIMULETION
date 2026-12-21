'use client';

import React from 'react';
import { X, CheckCircle2, AlertTriangle, Navigation, Radio } from 'lucide-react';
import BasinHeightmapMap from '@/components/BasinHeightmapMap';
import { computeMissionMetrics } from '@/lib/sim/engine';
import { UI_STRINGS } from '@/lib/i18n/ui';
import { InteractionToolId, ReplayFrame, SimulationState, UiLanguage } from '@/lib/sim/types';

interface TelemetryDrawerProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  replayFrame: ReplayFrame | null;
  onConfirmHumanReview: () => void;
  onNavigateWorld?: (x: number, z: number) => void;
  interactionTool?: InteractionToolId;
  onWaterInteract?: (x: number, z: number, tool: InteractionToolId) => void;
  uiLang?: UiLanguage;
}

export default function TelemetryDrawer({
  open,
  onClose,
  sim,
  replayFrame,
  onConfirmHumanReview,
  onNavigateWorld,
  interactionTool = 'view',
  onWaterInteract,
  uiLang = 'uz',
}: TelemetryDrawerProps) {
  const isUz = uiLang === 'uz';
  const t = UI_STRINGS[uiLang];
  if (!open) return null;

  const metrics = computeMissionMetrics(sim);
  const sc = sim.scenario;

  const dronePos = replayFrame ? replayFrame.dronePos : sim.drone.position;
  const usvX = replayFrame ? replayFrame.usvX : sim.usv.x;
  const usvZ = replayFrame ? replayFrame.usvZ : sim.usv.z;
  const usvPath = replayFrame ? replayFrame.usvPath : sim.usv.plannedPath;
  const humanX = replayFrame ? replayFrame.humanX : sim.human.x;
  const humanZ = replayFrame ? replayFrame.humanZ : sim.human.z;
  const estPos = replayFrame ? replayFrame.estimatedPos : sim.perception.estimatedPos;
  const uncRad = replayFrame
    ? replayFrame.uncertaintyRadiusM
    : sim.perception.uncertaintyRadiusM;
  const footprint = replayFrame
    ? replayFrame.footprintCorners
    : sim.perception.footprintCorners;

  return (
    <aside
      aria-label="Mission Telemetry and Tactical Map"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[460px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {t.telemetryTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {sc.name} · {sc.crs}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Telemetry Drawer"
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* 2D Top-Down Topographic Relief & Tactical Map */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              {t.telemetryMapTitle}
            </span>
            <span>{uiLang === 'uz' ? "Tog' · Daryo · Okean" : 'Mountain · River · Ocean'}</span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#07090E] p-2">
            <BasinHeightmapMap
              scenario={sc}
              dronePos={dronePos}
              usvPos={{ x: usvX, z: usvZ }}
              humanPos={{ x: humanX, z: humanZ, present: sim.human.present }}
              estimatedPos={estPos}
              uncertaintyRadiusM={uncRad}
              usvPath={usvPath}
              footprintCorners={footprint}
              initialMode="macro"
              onSelectWorldPoint={onNavigateWorld}
              interactionTool={interactionTool}
              onWaterInteract={onWaterInteract}
              queuedSurvivors={sim.rescueQueue}
              uiLang={uiLang}
            />
          </div>
        </section>

        {/* Human-in-the-Loop Review Alert */}
        {sim.perception.trackId && !sim.operatorReviewed && (
          <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-950/20 space-y-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-medium text-amber-200">
                  {t.telemetryReviewTitle} · {sim.perception.trackId}
                </p>
                <p className="text-slate-300">
                  AI:{' '}
                  <span className="font-mono text-amber-300">
                    {sim.perception.behaviourLabel}
                  </span>{' '}
                  ({(sim.perception.confidence * 100).toFixed(0)}%).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onConfirmHumanReview}
              className="w-full py-1.5 px-3 text-xs font-medium rounded-md bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors"
            >
              {t.telemetryConfirmBtn}
            </button>
          </div>
        )}
        {sim.operatorReviewed && (
          <div className="px-3.5 py-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {isUz
                ? 'Operator USV avtonom yaqinlashishi uchun nishonni tasdiqladi.'
                : 'Operator verified target track for autonomous USV approach.'}
            </span>
          </div>
        )}

        {/* Quantitative Metrics Grid */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-slate-300">
            {isUz ? "O'lchangan Samaradorlik Ko'rsatkichlari" : 'Measured Performance Metrics'}
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <MetricCard
              label={isUz ? "O'rtacha geo xatolik" : 'Mean Geo Error'}
              value={
                sim.geoErrorSamples.length > 0
                  ? `${metrics.meanGeolocationErrorM.toFixed(2)} m`
                  : '—'
              }
              sub={`R95 ${isUz ? 'qamrov' : 'coverage'} ${metrics.uncertaintyCoveragePct}%`}
            />
            <MetricCard
              label={isUz ? 'Kuzatuv uzluksizligi' : 'Track Continuity'}
              value={`${metrics.trackContinuityPct}%`}
              sub={`${isUz ? 'ID almashishi' : 'ID switches'}: ${metrics.identitySwitches}`}
            />
            <MetricCard
              label={isUz ? 'USV navigatsiyasi' : 'USV Navigation'}
              value={`${sim.usv.speedMps.toFixed(1)} m/s`}
              sub={`${isUz ? "To'qnashuv" : 'Collisions'}: ${metrics.usvCollisionCount} · XTE ${metrics.usvCrossTrackErrorM.toFixed(1)}m`}
            />
            <MetricCard
              label={isUz ? 'Dron qidiruvi va quvvat' : 'UAV Search & Power'}
              value={`${metrics.droneSearchCoveragePct}%`}
              sub={`${isUz ? 'Batareya' : 'Battery'}: ${metrics.droneBatteryRemainingPct.toFixed(1)}%`}
            />
            <MetricCard
              label={isUz ? 'Odam holati' : 'Human State'}
              value={t.humanStateLabels[sim.human.behaviourState] ?? sim.human.behaviourState.replace('_', ' ')}
              sub={`${isUz ? 'Charchoq' : 'Fatigue'}: ${Math.round(sim.human.fatigue * 100)}% · Vis ${Math.round(sim.human.visibility * 100)}%`}
            />
            <MetricCard
              label={isUz ? 'Aloqa va himoya' : 'Comms & Stale Guard'}
              value={
                sim.drone.commsOk
                  ? isUz
                    ? 'Aloqa barqaror'
                    : 'Link Nominal'
                  : isUz
                    ? 'Aloqa uzildi'
                    : 'Link Lost'
              }
              sub={`${isUz ? 'Rad etildi' : 'Stale rejected'}: ${metrics.staleMessagesRejected}`}
            />
          </div>
        </section>

        {/* Versioned Target Report Contract */}
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Radio className="w-3.5 h-3.5 text-cyan-400" />
            <span>{isUz ? 'So‘nggi nishon uzatish paketi' : 'Latest Target Handoff Contract'}</span>
          </div>
          {sim.latestReport ? (
            <pre className="p-3 rounded-lg bg-[#07090E] border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {JSON.stringify(sim.latestReport, null, 2)}
            </pre>
          ) : (
            <p className="p-3 rounded-lg bg-[#07090E] border border-slate-800 text-xs text-slate-500">
              {isUz
                ? 'Hali nishon xabari yuborilmagan. Qidiruvni boshlang.'
                : 'No target handoff message published yet. Launch the drone search to acquire targets.'}
            </p>
          )}
        </section>

        {/* Mission Event Log */}
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Navigation className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {isUz ? 'Missiya voqealar jurnali' : 'Mission Timeline'} ({sim.events.length})
            </span>
          </div>
          <div className="space-y-1.5">
            {sim.events.map((ev) => (
              <div
                key={ev.id}
                className="p-2.5 rounded-lg border border-slate-800 bg-[#07090E] text-xs space-y-0.5"
              >
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                  <span>{ev.actor}</span>
                  <span>T+{ev.timeS.toFixed(1)}s</span>
                </div>
                <p
                  className={
                    ev.severity === 'success'
                      ? 'font-medium text-emerald-300'
                      : ev.severity === 'alert'
                        ? 'font-medium text-amber-300'
                        : ev.severity === 'warning'
                          ? 'font-medium text-orange-300'
                          : 'font-medium text-slate-200'
                  }
                >
                  {ev.title}
                </p>
                <p className="text-slate-400 text-[11px]">{ev.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}

function MetricCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="p-3 rounded-lg border border-slate-800 bg-[#07090E]">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 text-base font-mono font-semibold tabular-nums text-slate-100">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
        {sub}
      </div>
    </div>
  );
}
