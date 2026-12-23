'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { Check, Copy, Gauge, X } from 'lucide-react';

export interface PerfSnapshot {
  scenario: string;
  timestamp: string;
  fps: number;
  avgFrameMs: number;
  worstFrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  jsHeapMb: number | null;
}

export interface PerfMonitorHandle {
  isActive: () => boolean;
  recordFrame: (
    nowMs: number,
    frameDeltaMs: number,
    renderer: THREE.WebGLRenderer,
    scenario: string
  ) => void;
  getLatestSnapshot: () => PerfSnapshot | null;
}

const SAMPLE_WINDOW_MS = 500;

export function usePerfModeEnabled(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get('perf') === '1',
    () => false
  );
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe clipboard permissions
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

interface PerfMonitorOverlayProps {
  enabled: boolean;
  initialScenario: string;
  handleRef: React.MutableRefObject<PerfMonitorHandle | null>;
  testId?: string;
}

export default function PerfMonitorOverlay({
  enabled,
  initialScenario,
  handleRef,
  testId = 'perf-overlay',
}: PerfMonitorOverlayProps) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);

  const openRef = useRef(open);
  const copiedTimerRef = useRef<number | null>(null);
  const scenarioRef = useRef<HTMLSpanElement | null>(null);
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  const avgMsRef = useRef<HTMLSpanElement | null>(null);
  const worstMsRef = useRef<HTMLSpanElement | null>(null);
  const callsRef = useRef<HTMLSpanElement | null>(null);
  const trisRef = useRef<HTMLSpanElement | null>(null);
  const geoTexRef = useRef<HTMLSpanElement | null>(null);
  const memRef = useRef<HTMLSpanElement | null>(null);

  const stateRef = useRef<{
    sampleStartMs: number;
    frameCount: number;
    frameTimeSumMs: number;
    worstFrameMs: number;
    snapshot: PerfSnapshot | null;
  }>({
    sampleStartMs: 0,
    frameCount: 0,
    frameTimeSumMs: 0,
    worstFrameMs: 0,
    snapshot: null,
  });

  useEffect(() => {
    openRef.current = open;
    if (open) {
      // Reset sampling window on reopen so stale paused frames don't pollute worst frame time
      const s = stateRef.current;
      s.sampleStartMs = 0;
      s.frameCount = 0;
      s.frameTimeSumMs = 0;
      s.worstFrameMs = 0;
    }
  }, [open]);

  useEffect(() => {
    if (!enabled) {
      handleRef.current = null;
      return;
    }

    handleRef.current = {
      isActive: () => openRef.current,
      getLatestSnapshot: () => stateRef.current.snapshot,
      recordFrame: (nowMs, frameDeltaMs, renderer, scenario) => {
        if (!openRef.current) return;
        const s = stateRef.current;
        if (s.sampleStartMs === 0) {
          s.sampleStartMs = nowMs;
          s.frameCount = 0;
          s.frameTimeSumMs = 0;
          s.worstFrameMs = 0;
        }
        s.frameCount += 1;
        if (frameDeltaMs > 0 && frameDeltaMs < 10_000) {
          s.frameTimeSumMs += frameDeltaMs;
          if (frameDeltaMs > s.worstFrameMs) {
            s.worstFrameMs = frameDeltaMs;
          }
        }

        const elapsedMs = nowMs - s.sampleStartMs;
        if (elapsedMs < SAMPLE_WINDOW_MS) return;

        const fps = Number(((s.frameCount * 1000) / elapsedMs).toFixed(1));
        const avgFrameMs = Number((s.frameTimeSumMs / s.frameCount).toFixed(2));
        const worstFrameMs = Number(s.worstFrameMs.toFixed(2));
        const info = renderer.info;
        const perfMem = (
          performance as Performance & {
            memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
          }
        ).memory;
        const jsHeapMb = perfMem
          ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1))
          : null;

        s.snapshot = {
          scenario,
          timestamp: new Date().toISOString(),
          fps,
          avgFrameMs,
          worstFrameMs,
          drawCalls: info.render.calls,
          triangles: info.render.triangles,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          jsHeapMb,
        };

        if (scenarioRef.current) scenarioRef.current.textContent = scenario;
        if (fpsRef.current) fpsRef.current.textContent = fps.toFixed(1);
        if (avgMsRef.current) avgMsRef.current.textContent = `${avgFrameMs.toFixed(2)} ms`;
        if (worstMsRef.current) worstMsRef.current.textContent = `${worstFrameMs.toFixed(2)} ms`;
        if (callsRef.current) callsRef.current.textContent = info.render.calls.toLocaleString();
        if (trisRef.current) trisRef.current.textContent = info.render.triangles.toLocaleString();
        if (geoTexRef.current) {
          geoTexRef.current.textContent = `${info.memory.geometries} / ${info.memory.textures}`;
        }
        if (memRef.current) {
          memRef.current.textContent = jsHeapMb !== null ? `${jsHeapMb.toFixed(1)} MB` : 'N/A';
        }

        s.sampleStartMs = nowMs;
        s.frameCount = 0;
        s.frameTimeSumMs = 0;
        s.worstFrameMs = 0;
      },
    };

    return () => {
      handleRef.current = null;
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, [enabled, handleRef]);

  if (!enabled) return null;

  const handleCopy = async () => {
    const snap =
      stateRef.current.snapshot ?? {
        scenario: initialScenario,
        timestamp: new Date().toISOString(),
        fps: 0,
        avgFrameMs: 0,
        worstFrameMs: 0,
        drawCalls: 0,
        triangles: 0,
        geometries: 0,
        textures: 0,
        jsHeapMb: null,
      };
    const ok = await copyTextSafe(JSON.stringify(snap, null, 2));
    if (ok) {
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimerRef.current = null;
      }, 1500);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid={`${testId}-reopen`}
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-[#060B14]/92 px-2.5 py-1.5 font-mono text-[11px] font-medium text-cyan-300 hover:bg-[#0B1322] transition-colors"
      >
        <Gauge className="h-3.5 w-3.5" />
        PERF
      </button>
    );
  }

  return (
    <div
      data-testid={testId}
      className="fixed bottom-4 left-4 z-40 w-[238px] rounded-lg border border-cyan-500/40 bg-[#060B14]/92 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-200 shadow-lg select-text"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1">
        <div className="min-w-0 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-cyan-300">
          <Gauge className="h-3 w-3 shrink-0" />
          <span ref={scenarioRef} className="truncate text-slate-200 normal-case">
            {initialScenario}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            data-testid={`${testId}-copy`}
            title="Copy JSON"
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 text-[10px] text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition-colors"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            data-testid={`${testId}-close`}
            aria-label="Close perf monitor"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums">
        <span className="text-slate-400">FPS:</span>
        <span ref={fpsRef} className="text-right text-emerald-300">--</span>

        <span className="text-slate-400">Avg frame:</span>
        <span ref={avgMsRef} className="text-right text-slate-100">--</span>

        <span className="text-slate-400">Worst frame:</span>
        <span ref={worstMsRef} className="text-right text-amber-200">--</span>

        <span className="text-slate-400">Draw calls:</span>
        <span ref={callsRef} className="text-right text-slate-100">--</span>

        <span className="text-slate-400">Triangles:</span>
        <span ref={trisRef} className="text-right text-slate-100">--</span>

        <span className="text-slate-400">Geo / Tex:</span>
        <span ref={geoTexRef} className="text-right text-slate-100">--</span>

        <span className="text-slate-400">JS Heap:</span>
        <span ref={memRef} className="text-right text-amber-300">--</span>
      </div>
    </div>
  );
}
