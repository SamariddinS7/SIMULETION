'use client';

import React, { useState } from 'react';
import { X, Play, CheckCircle2, XCircle, ShieldAlert } from 'lucide-react';
import { runVerificationSuite } from '@/lib/sim/verifier';
import { UI_STRINGS } from '@/lib/i18n/ui';
import { UiLanguage, VerificationCaseResult } from '@/lib/sim/types';

interface ValidationDrawerProps {
  open: boolean;
  onClose: () => void;
  uiLang?: UiLanguage;
}

const ADAPTED_STACK = [
  {
    layer: '3D Presentation & Assets',
    dossierOriginal: 'Unreal Engine 5 & Blender',
    adaptedStack: 'Three.js (WebGL2, PBR Studio Rig, 3–12 Part Procedural Groups)',
  },
  {
    layer: 'Hydrology & Flood Field',
    dossierOriginal: 'HEC-RAS / GeoClaw',
    adaptedStack: 'TypeScript Analytical 2D Flow Solver (L1 River & Wake Model)',
  },
  {
    layer: 'Robotics & Middleware',
    dossierOriginal: 'ROS 2, Gazebo, VRX, PX4 SITL',
    adaptedStack: 'Typed TS Autonomy Loops & Versioned Message Contracts',
  },
  {
    layer: 'AI Perception & Geo',
    dossierOriginal: 'Python, OpenCV, YOLO',
    adaptedStack: 'Camera Frustum Projection, Temporal Tracker & @google/genai',
  },
  {
    layer: 'Dashboard & Backend',
    dossierOriginal: 'Python Service Layer + Web App',
    adaptedStack: 'Next.js 15 App Router, React 19, TypeScript & Tailwind v4',
  },
];

export default function ValidationDrawer({
  open,
  onClose,
  uiLang = 'uz',
}: ValidationDrawerProps) {
  const [results, setResults] = useState<VerificationCaseResult[]>(() =>
    runVerificationSuite()
  );
  const t = UI_STRINGS[uiLang];
  const isUz = uiLang === 'uz';

  if (!open) return null;

  const passedCount = results.filter((r) => r.passed).length;

  return (
    <aside
      aria-label="Verification Suite and Adapted Architecture"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[480px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {t.validationTitle}
          </h2>
          <p className="text-xs text-slate-400">
            {t.validationSubtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Validation Drawer"
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Verification Suite */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">
                {isUz
                  ? `Avtomatik Tekshiruv (${passedCount}/${results.length} o‘tdi)`
                  : `Automated Verification Suite (${passedCount}/${results.length} Passed)`}
              </h3>
              <p className="text-[11px] text-slate-400">
                {isUz
                  ? 'Sof simulyatsiya modullarida bajarilgan deterministik testlar'
                  : 'Deterministic checks executed against pure simulation modules'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResults(runVerificationSuite())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{t.validationRunBtn}</span>
            </button>
          </div>

          <div className="space-y-2">
            {results.map((tc) => (
              <div
                key={tc.id}
                className="p-3 rounded-lg border border-slate-800 bg-[#07090E] space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-100">
                    {tc.id} · {tc.name}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                      tc.passed ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {tc.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5" />
                    )}
                    {tc.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{tc.criterion}</p>
                <p className="text-[11px] font-mono text-cyan-300">
                  {isUz ? 'O‘lchandi' : 'Measured'}: {tc.measuredOutput}
                </p>
                <p className="text-[11px] text-slate-500">
                  {isUz ? 'Cheklov' : 'Limitation'}: {tc.limitationNote}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Replaced Software & Language Stack */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-200">
            {isUz
              ? 'Moslashtirilgan Arxitektura va Texnologiyalar'
              : 'Adapted Architecture & Tool Replacement'}
          </h3>
          <div className="rounded-lg border border-slate-800 overflow-hidden">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#07090E] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 px-2.5 font-medium">{isUz ? 'Quyi tizim' : 'Subsystem'}</th>
                  <th className="py-2 px-2.5 font-medium">{isUz ? 'Faol yechim' : 'Active Implementation'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-[#0B0E17]">
                {ADAPTED_STACK.map((row) => (
                  <tr key={row.layer}>
                    <td className="py-2 px-2.5 text-slate-300 align-top">
                      <div className="font-medium">{row.layer}</div>
                      <div className="text-[10px] text-slate-500">
                        {isUz ? 'Asl' : 'Replaced'}: {row.dossierOriginal}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-cyan-200 align-top">
                      {row.adaptedStack}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Safety & Limitations */}
        <section className="p-3.5 rounded-lg border border-slate-800 bg-[#07090E] space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
            <ShieldAlert className="w-4 h-4" />
            <span>
              {isUz
                ? 'Xavfsizlik, Etika va Chegaralar'
                : 'Safety, Ethics & Operational Boundary'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {isUz
              ? 'Ushbu raqamli egizak faqat tadqiqot va namoyish uchun mo‘ljallangan simulyatsiyadir. Aniqlashlar, geolokatsiya baholari va oqim maydonlari haqiqiy favqulodda dispetcherlik tizimi o‘rnini bosmaydi.'
              : 'This digital twin is a simulation-only research and demonstration baseline. Simulated detections, geolocation estimates, fatigue curves, and flood flow fields do not represent real emergency dispatch authority or validated clinical drowning prediction.'}
          </p>
        </section>
      </div>
    </aside>
  );
}
