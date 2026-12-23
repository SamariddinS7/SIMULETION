'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Compass, Eye, Flame, Maximize2, Minimize2, Radio, X } from 'lucide-react';
import type { SimulationState, UiLanguage } from '@/lib/sim/types';

interface FloatingRadarOverlayProps {
  sim: SimulationState;
  open: boolean;
  onClose: () => void;
  uiLang?: UiLanguage;
}

export default function FloatingRadarOverlay({
  sim,
  open,
  onClose,
  uiLang = 'uz',
}: FloatingRadarOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [thermalPip, setThermalPip] = useState(true);
  const [sweepAngle, setSweepAngle] = useState(0);

  const isUz = uiLang === 'uz';

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      setSweepAngle((a) => (a + 0.04) % (Math.PI * 2));
    }, 40);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open || minimized) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(cx, cy) - 10;

    ctx.clearRect(0, 0, w, h);

    // Background HUD ring
    ctx.fillStyle = thermalPip ? 'rgba(15, 23, 42, 0.92)' : 'rgba(7, 9, 14, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = thermalPip ? 'rgba(251, 146, 60, 0.4)' : 'rgba(34, 211, 238, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Concentric radar circles
    [0.33, 0.66, 1.0].forEach((ratio) => {
      ctx.strokeStyle = thermalPip ? 'rgba(251, 146, 60, 0.2)' : 'rgba(34, 211, 238, 0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, radius * ratio, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    // Sweep line
    const xEnd = cx + Math.cos(sweepAngle) * radius;
    const yEnd = cy + Math.sin(sweepAngle) * radius;
    const grad = ctx.createLinearGradient(cx, cy, xEnd, yEnd);
    grad.addColorStop(0, thermalPip ? 'rgba(251, 146, 60, 0.6)' : 'rgba(34, 211, 238, 0.6)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(xEnd, yEnd);
    ctx.stroke();

    // Map world coordinates to radar canvas (-1200m to +1200m range)
    const worldRangeM = 1200;
    const mapXtoCanvas = (wx: number) => cx + (wx / worldRangeM) * radius * 0.85;
    const mapZtoCanvas = (wz: number) => cy + (wz / worldRangeM) * radius * 0.85;

    // Render Drone blip
    const droneCanvasX = mapXtoCanvas(sim.drone.position.x);
    const droneCanvasZ = mapZtoCanvas(sim.drone.position.z);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(droneCanvasX, droneCanvasZ, 4, 0, Math.PI * 2);
    ctx.fill();

    // Render USV blip
    const usvCanvasX = mapXtoCanvas(sim.usv.x);
    const usvCanvasZ = mapZtoCanvas(sim.usv.z);
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(usvCanvasX, usvCanvasZ, 4, 0, Math.PI * 2);
    ctx.fill();

    // Render human / survivor blip
    if (sim.human.present) {
      const humCanvasX = mapXtoCanvas(sim.human.x);
      const humCanvasZ = mapZtoCanvas(sim.human.z);
      ctx.fillStyle = thermalPip ? '#fef08a' : '#facc15';
      ctx.beginPath();
      ctx.arc(humCanvasX, humCanvasZ, 5, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing ring around survivor
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(humCanvasX, humCanvasZ, 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Render queued survivors
    for (const q of sim.rescueQueue) {
      const qx = mapXtoCanvas(q.x);
      const qz = mapZtoCanvas(q.z);
      ctx.fillStyle = q.behaviourState === 'rescued' ? '#34d399' : '#f87171';
      ctx.beginPath();
      ctx.arc(qx, qz, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [open, minimized, thermalPip, sweepAngle, sim]);

  if (!open) return null;

  return (
    <aside
      aria-label="Floating Tactical Minimap Radar & Thermal Viewfinder"
      className={`fixed z-30 transition-all duration-200 rounded-xl bg-[#0B0E17]/95 border shadow-2xl overflow-hidden ${
        minimized
          ? 'bottom-20 right-4 w-48 h-12'
          : 'bottom-20 right-4 w-64 h-72 border-cyan-500/40'
      }`}
    >
      <div className="flex items-center justify-between px-3 py-2 bg-[#07090E] border-b border-slate-800 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
          <Compass className="w-3.5 h-3.5 text-cyan-400 animate-spin" style={{ animationDuration: '10s' }} />
          <span>{isUz ? 'Taktiq Radar & IR' : 'Tactical Radar & IR'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setThermalPip((t) => !t)}
            aria-label="Toggle Thermal IR Mode"
            className={`p-1 rounded text-[11px] transition-colors ${
              thermalPip ? 'text-orange-400 bg-orange-950/40' : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Thermal Viewfinder Mode"
          >
            <Flame className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label="Minimize Radar"
            className="p-1 rounded text-slate-400 hover:text-slate-200"
          >
            {minimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Radar"
            className="p-1 rounded text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="relative p-2.5 flex flex-col items-center justify-center space-y-2">
          <div className="relative w-56 h-56 rounded-full overflow-hidden border border-cyan-500/30 bg-[#07090E]">
            <canvas ref={canvasRef} width={224} height={224} className="w-full h-full" />
            {thermalPip && (
              <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-orange-950/80 border border-orange-500/50 text-[9px] font-mono text-orange-200">
                FLIR IR-X
              </div>
            )}
          </div>
          <div className="flex items-center justify-between w-full px-1 text-[10px] font-mono text-slate-400">
            <span>DRONE: {Math.round(sim.drone.position.x)}, {Math.round(sim.drone.position.z)}</span>
            <span className="text-cyan-300">USV: {Math.round(sim.usv.x)}, {Math.round(sim.usv.z)}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
