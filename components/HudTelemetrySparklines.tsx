'use client';

import React, { useMemo } from 'react';
import { ReplayFrame, SimulationState, UiLanguage } from '@/lib/sim/types';

interface HudTelemetrySparklinesProps {
  sim: SimulationState;
  replayMode: boolean;
  replayIndex: number;
  uiLang: UiLanguage;
}

interface SparklineCardProps {
  label: string;
  valueText: string;
  color: string;
  fillColor: string;
  values: number[];
  minBound?: number;
  maxBound?: number;
  activeIdx: number | null;
}

function SparklineCard({
  label,
  valueText,
  color,
  fillColor,
  values,
  minBound,
  maxBound,
  activeIdx,
}: SparklineCardProps) {
  const width = 92;
  const height = 24;
  const padY = 2;

  const { linePoints, areaPath, cursorX, cursorY } = useMemo(() => {
    const safeVals = values.length > 0 ? values : [0];
    let minV = minBound ?? Infinity;
    let maxV = maxBound ?? -Infinity;
    if (minBound === undefined || maxBound === undefined) {
      for (const v of safeVals) {
        if (Number.isFinite(v)) {
          if (minBound === undefined && v < minV) minV = v;
          if (maxBound === undefined && v > maxV) maxV = v;
        }
      }
    }
    if (!Number.isFinite(minV)) minV = 0;
    if (!Number.isFinite(maxV)) maxV = 1;
    if (Math.abs(maxV - minV) < 1e-4) {
      maxV = minV + 1;
    }

    const toY = (v: number) => {
      const clamped = Math.max(minV, Math.min(maxV, v));
      const norm = (clamped - minV) / (maxV - minV);
      return height - padY - norm * (height - padY * 2);
    };

    if (safeVals.length === 1) {
      const y = toY(safeVals[0]);
      const pts = `0,${y.toFixed(1)} ${width},${y.toFixed(1)}`;
      return {
        linePoints: pts,
        areaPath: `M 0,${height} L 0,${y.toFixed(1)} L ${width},${y.toFixed(1)} L ${width},${height} Z`,
        cursorX: activeIdx !== null ? width : null,
        cursorY: activeIdx !== null ? y : null,
      };
    }

    const coords = safeVals.map((v, i) => {
      const x = (i / (safeVals.length - 1)) * width;
      const y = toY(v);
      return { x, y };
    });

    const pts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area = `M 0,${height} L ${pts} L ${width},${height} Z`;

    let cX: number | null = null;
    let cY: number | null = null;
    if (activeIdx !== null && activeIdx >= 0 && activeIdx < coords.length) {
      cX = coords[activeIdx].x;
      cY = coords[activeIdx].y;
    }

    return { linePoints: pts, areaPath: area, cursorX: cX, cursorY: cY };
  }, [values, minBound, maxBound, activeIdx]);

  return (
    <div className="bg-[#07090E] border border-slate-800/90 rounded-md px-1.5 py-1 flex flex-col gap-0.5 min-w-0">
      <div className="flex items-center justify-between gap-1 text-[9px] font-mono leading-none">
        <span className="text-slate-400 truncate">{label}</span>
        <span className="tabular-nums font-semibold shrink-0" style={{ color }}>
          {valueText}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[22px] block overflow-visible"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={areaPath} fill={fillColor} />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />
        {cursorX !== null && cursorY !== null && (
          <line
            x1={cursorX}
            y1={0}
            x2={cursorX}
            y2={height}
            stroke="#f8fafc"
            strokeWidth="1"
            strokeOpacity="0.65"
          />
        )}
      </svg>
    </div>
  );
}

const MAX_POINTS = 60;

export default function HudTelemetrySparklines({
  sim,
  replayMode,
  replayIndex,
  uiLang,
}: HudTelemetrySparklinesProps) {
  const isUz = uiLang === 'uz';

  const { windowFrames, activeIdx, latestFrame } = useMemo(() => {
    const frames = sim.replayFrames;
    if (frames.length === 0) {
      return {
        windowFrames: [] as ReplayFrame[],
        activeIdx: null as number | null,
        latestFrame: null as ReplayFrame | null,
      };
    }
    const start = Math.max(0, frames.length - MAX_POINTS);
    const sliced = frames.slice(start);
    const idx = replayMode
      ? Math.max(0, Math.min(sliced.length - 1, replayIndex - start))
      : null;
    const current = replayMode
      ? frames[Math.max(0, Math.min(frames.length - 1, replayIndex))]
      : null;
    return { windowFrames: sliced, activeIdx: idx, latestFrame: current };
  }, [sim.replayFrames, replayMode, replayIndex]);

  const speedVals = useMemo(() => {
    const vals = windowFrames.map((f) => f.usvSpeed);
    if (!replayMode) vals.push(sim.usv.speedMps);
    return vals;
  }, [windowFrames, replayMode, sim.usv.speedMps]);

  const fatigueVals = useMemo(() => {
    const vals = windowFrames.map((f) => f.humanFatigue * 100);
    if (!replayMode) vals.push(sim.human.fatigue * 100);
    return vals;
  }, [windowFrames, replayMode, sim.human.fatigue]);

  const confVals = useMemo(() => {
    const vals = windowFrames.map((f) => f.confidence * 100);
    if (!replayMode) vals.push(sim.perception.confidence * 100);
    return vals;
  }, [windowFrames, replayMode, sim.perception.confidence]);

  const currentSpeed = latestFrame ? latestFrame.usvSpeed : sim.usv.speedMps;
  const currentFatigue = (latestFrame ? latestFrame.humanFatigue : sim.human.fatigue) * 100;
  const currentConf = (latestFrame ? latestFrame.confidence : sim.perception.confidence) * 100;

  return (
    <div
      data-testid="hud-telemetry-sparklines"
      aria-label={isUz ? 'Jonli telemetriya grafiklari' : 'Live telemetry sparklines'}
      className="grid grid-cols-3 gap-1.5 pt-1.5 mt-1 border-t border-slate-800/80"
    >
      <SparklineCard
        label={isUz ? 'Kema' : 'USV'}
        valueText={`${currentSpeed.toFixed(1)}`}
        color="#22d3ee"
        fillColor="rgba(34, 211, 238, 0.14)"
        values={speedVals}
        minBound={0}
        maxBound={8}
        activeIdx={activeIdx}
      />
      <SparklineCard
        label={isUz ? 'Charchoq' : 'Fatigue'}
        valueText={`${Math.round(currentFatigue)}%`}
        color="#fbbf24"
        fillColor="rgba(251, 191, 36, 0.14)"
        values={fatigueVals}
        minBound={0}
        maxBound={100}
        activeIdx={activeIdx}
      />
      <SparklineCard
        label={isUz ? 'Ishonch' : 'Conf.'}
        valueText={`${Math.round(currentConf)}%`}
        color="#34d399"
        fillColor="rgba(52, 211, 153, 0.14)"
        values={confVals}
        minBound={0}
        maxBound={100}
        activeIdx={activeIdx}
      />
    </div>
  );
}
