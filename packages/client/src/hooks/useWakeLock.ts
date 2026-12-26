import { useEffect } from 'react';

/**
 * Keeps the screen awake via the Screen Wake Lock API (supported on HTTPS in
 * iOS Safari 16.4+/18.4+, Android Chrome, and Desktop browsers).
 * Automatically re-acquires the lock when returning from background (`visibilitychange`)
 * or after the first user tap if initial request required a gesture.
 */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;

    let active = true;
    let sentinel: WakeLockSentinel | null = null;

    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
        sentinel.addEventListener('release', () => {
          sentinel = null;
        });
      } catch {
        // Silently ignore (e.g., Low Power Mode or before user gesture)
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    const onFirstGesture = () => {
      void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', onFirstGesture);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [enabled]);
}

/**
 * Detects iOS devices (iPhone/iPad).
 * On iOS, links scanned via Control Center "Code Scanner" open in an ephemeral
 * in-app WebView instead of a persistent Safari tab.
 */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIos = /iPhone|iPad|iPod/i.test(ua);
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

/**
 * Heuristic to check if running inside a standalone PWA (Add to Home Screen).
 */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    window.matchMedia?.('(display-mode: standalone)')?.matches === true
  );
}
