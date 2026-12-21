'use client';

import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { DetectorTone, SituationDetectorItem, UiLanguage } from '@/lib/sim/types';

export function toneLabel(tone: DetectorTone, uiLang: UiLanguage = 'uz'): string {
  if (uiLang === 'en') {
    if (tone === 'critical') return 'Critical';
    if (tone === 'caution') return 'Caution';
    return 'Nominal';
  }
  if (tone === 'critical') return 'Xavf';
  if (tone === 'caution') return 'Diqqat';
  return 'Normal';
}

export function toneStyles(tone: DetectorTone): {
  badgeText: string;
  border: string;
  surface: string;
  iconClass: string;
} {
  if (tone === 'critical') {
    return {
      badgeText: 'text-rose-300',
      border: 'border-rose-500/45',
      surface: 'bg-rose-950/20',
      iconClass: 'text-rose-400',
    };
  }
  if (tone === 'caution') {
    return {
      badgeText: 'text-amber-300',
      border: 'border-amber-500/45',
      surface: 'bg-amber-950/15',
      iconClass: 'text-amber-400',
    };
  }
  return {
    badgeText: 'text-emerald-300',
    border: 'border-emerald-500/35',
    surface: 'bg-emerald-950/15',
    iconClass: 'text-emerald-400',
  };
}

export function DetectorToneIcon({
  tone,
  className = 'w-3.5 h-3.5',
}: {
  tone: DetectorTone;
  className?: string;
}) {
  if (tone === 'critical') {
    return <XCircle className={`${className} text-rose-400 shrink-0`} />;
  }
  if (tone === 'caution') {
    return <AlertTriangle className={`${className} text-amber-400 shrink-0`} />;
  }
  return <CheckCircle2 className={`${className} text-emerald-400 shrink-0`} />;
}

export default function SituationDetectorList({
  items,
  uiLang = 'uz',
}: {
  items: SituationDetectorItem[];
  uiLang?: UiLanguage;
}) {
  return (
    <div className="space-y-1.5">
      {items.map((item) => {
        const st = toneStyles(item.tone);
        return (
          <div
            key={item.id}
            data-detector-tone={item.tone}
            className={`px-3 py-2 rounded-lg border ${st.border} ${st.surface} space-y-0.5`}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <DetectorToneIcon tone={item.tone} />
                <span className="font-medium text-slate-200 truncate">
                  {item.label}
                </span>
              </div>
              <span
                className={`font-mono text-[11px] font-medium tabular-nums shrink-0 ${st.badgeText}`}
              >
                {toneLabel(item.tone, uiLang)} · {item.statusText}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 pl-5">{item.detail}</p>
          </div>
        );
      })}
    </div>
  );
}
