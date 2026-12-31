import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { CLIENT_VERSION, subscribeServerVersion } from '../../lib/version.js';

interface VersionUpdateBannerProps {
  onReload?: () => void;
  checkIntervalMs?: number;
  minCheckGapMs?: number;
}

export const VersionUpdateBanner: React.FC<VersionUpdateBannerProps> = ({
  onReload,
  checkIntervalMs = 60_000,
  minCheckGapMs = 10_000,
}) => {
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const handleDetectedVersion = useCallback((version: string | undefined) => {
    if (!version || typeof version !== 'string') return;
    const clean = version.trim();
    if (!clean) return;
    setServerVersion(clean);
  }, []);

  const checkHealthVersion = useCallback(
    async (force = false) => {
      if (typeof fetch !== 'function') return;
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < minCheckGapMs) return;
      lastCheckAtRef.current = now;
      try {
        const res = await fetch('/health', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown };
        if (typeof data?.version === 'string' && data.version.trim()) {
          handleDetectedVersion(data.version);
        }
      } catch {
        // Ignore transient offline/network errors silently
      }
    },
    [handleDetectedVersion, minCheckGapMs],
  );

  useEffect(() => {
    const unsubscribe = subscribeServerVersion(handleDetectedVersion);
    void checkHealthVersion(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkHealthVersion(false);
      }
    };
    const onFocusOrOnline = () => {
      void checkHealthVersion(false);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkHealthVersion(true);
      }
    }, checkIntervalMs);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      window.clearInterval(intervalId);
    };
  }, [checkHealthVersion, checkIntervalMs, handleDetectedVersion]);

  const isOutdated =
    Boolean(serverVersion) &&
    serverVersion !== CLIENT_VERSION &&
    dismissedVersion !== serverVersion;

  if (!isOutdated || !serverVersion) return null;

  const handleReload = () => {
    if (onReload) {
      onReload();
    } else {
      window.location.reload();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="version-update-banner"
      className="fixed top-3 inset-x-3 z-[60] flex justify-center pointer-events-none"
    >
      <div className="pointer-events-auto max-w-xl w-full rounded-2xl bg-plum-950/95 border-2 border-brand-gold px-3.5 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] flex flex-wrap items-center justify-between gap-2.5 text-cream backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="w-8 h-8 rounded-xl bg-brand-gold/20 border border-brand-gold/50 text-brand-gold flex items-center justify-center shrink-0">
            <RefreshCw className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-brand-gold leading-tight">
              Nova versão disponível (v{serverVersion})
            </div>
            <div className="text-[11px] font-semibold text-cream/80 leading-snug">
              Esta página está na v{CLIENT_VERSION}. Atualize para evitar incompatibilidades.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="btn-reload-app"
            onClick={handleReload}
            className="cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 px-3 py-1.5 font-display text-xs font-extrabold text-plum-950 inline-flex items-center gap-1 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar agora
          </button>
          <button
            type="button"
            data-testid="btn-dismiss-update"
            onClick={() => setDismissedVersion(serverVersion)}
            aria-label="Fechar aviso de atualização"
            title="Atualizar depois"
            className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-1.5 text-cream/75 hover:text-cream transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
