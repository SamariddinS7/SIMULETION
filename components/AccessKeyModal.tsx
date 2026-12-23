'use client';

import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import type { UiLanguage } from '@/lib/sim/types';

interface AccessKeyModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
  uiLang?: UiLanguage;
}

export default function AccessKeyModal({
  open,
  onClose,
  onAuthenticated,
  uiLang = 'uz',
}: AccessKeyModalProps) {
  const isUz = uiLang === 'uz';
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError(isUz ? 'Kirish kodini kiriting.' : 'Enter an access code.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/auth/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) {
          setError(
            isUz
              ? 'Juda ko‘p urinish. Bir ozdan keyin qayta urining.'
              : 'Too many attempts. Please try again later.'
          );
        } else {
          setError(
            data.error ||
              (isUz ? 'Kirish kodi noto‘g‘ri.' : 'Invalid access code.')
          );
        }
        return;
      }
      setCode('');
      setError('');
      onAuthenticated();
    } catch {
      setError(
        isUz
          ? 'Server bilan bog‘lanishda xatolik.'
          : 'Could not reach the server.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-key-modal-title"
      data-testid="access-key-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#04070D]/80 px-4"
    >
      <div className="w-full max-w-sm rounded-xl border border-cyan-500/40 bg-[#0B1322] p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 id="access-key-modal-title" className="text-sm font-semibold">
                {isUz ? 'API kirish kodi talab qilinadi' : 'API Access Code Required'}
              </h2>
              <p className="text-xs text-slate-400">
                {isUz
                  ? 'Server tomonida tekshirilib, himoyalangan cookie saqlanadi.'
                  : 'Verified on the server and stored as an HttpOnly cookie.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUz ? 'Oynani yopish' : 'Close dialog'}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="hydrotwin-access-code-input"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              {isUz ? 'Kirish kodi' : 'Access code'}
            </label>
            <input
              id="hydrotwin-access-code-input"
              type="password"
              autoComplete="current-password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={submitting}
              placeholder={isUz ? 'Kodni kiriting...' : 'Enter code...'}
              className="w-full rounded-lg border border-slate-700 bg-[#060B14] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
            >
              {isUz ? 'Bekor qilish' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-[#04101B] hover:bg-cyan-400 disabled:opacity-60 transition-colors"
            >
              {submitting
                ? isUz
                  ? 'Tekshirilmoqda...'
                  : 'Verifying...'
                : isUz
                  ? 'Tasdiqlash'
                  : 'Unlock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
