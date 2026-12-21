'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Radio, X } from 'lucide-react';
import { MissionEvent, UiLanguage } from '@/lib/sim/types';

interface MissionAlertBannerProps {
  latestEvent: MissionEvent | null;
  uiLang: UiLanguage;
}

export default function MissionAlertBanner({
  latestEvent,
  uiLang,
}: MissionAlertBannerProps) {
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [expiredId, setExpiredId] = useState<string | null>(null);

  const eventId = latestEvent?.id ?? null;
  const isInitialSystemInfo =
    latestEvent?.actor === 'SYSTEM' && latestEvent.timeS === 0;

  useEffect(() => {
    if (!eventId || isInitialSystemInfo) return;
    const timer = window.setTimeout(() => {
      setExpiredId(eventId);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [eventId, isInitialSystemInfo]);

  const show =
    latestEvent !== null &&
    !isInitialSystemInfo &&
    expiredId !== latestEvent.id &&
    dismissedId !== latestEvent.id;

  const isUz = uiLang === 'uz';

  const tone = (() => {
    if (!latestEvent) return { border: 'border-cyan-500/50', accent: 'bg-cyan-400', text: 'text-cyan-200' };
    if (latestEvent.severity === 'alert') {
      return { border: 'border-rose-500/60', accent: 'bg-rose-400', text: 'text-rose-200' };
    }
    if (latestEvent.severity === 'warning') {
      return { border: 'border-amber-500/60', accent: 'bg-amber-400', text: 'text-amber-200' };
    }
    if (latestEvent.severity === 'success') {
      return { border: 'border-emerald-500/60', accent: 'bg-emerald-400', text: 'text-emerald-200' };
    }
    return { border: 'border-cyan-500/50', accent: 'bg-cyan-400', text: 'text-cyan-200' };
  })();

  const Icon =
    latestEvent?.severity === 'alert'
      ? Radio
      : latestEvent?.severity === 'warning'
        ? AlertTriangle
        : latestEvent?.severity === 'success'
          ? CheckCircle2
          : Info;

  return (
    <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-30 w-[min(460px,calc(100vw-24px))] flex justify-center">
      <AnimatePresence>
        {show && latestEvent && (
          <motion.div
            key={latestEvent.id}
            role="status"
            aria-live="polite"
            data-testid="mission-alert-banner"
            initial={{ opacity: 0, y: -14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`pointer-events-auto relative w-full overflow-hidden rounded-lg bg-[#0B0E17]/96 border ${tone.border} px-3.5 py-2.5 flex items-start gap-2.5 shadow-lg`}
          >
            <span className={`absolute left-0 top-0 bottom-0 w-1 ${tone.accent}`} />
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tone.text}`} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold truncate ${tone.text}`}>
                  {latestEvent.title}
                </span>
                <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                  T+{latestEvent.timeS.toFixed(1)}s
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                {latestEvent.detail}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedId(latestEvent.id)}
              aria-label={isUz ? 'Xabarni yopish' : 'Dismiss alert'}
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
