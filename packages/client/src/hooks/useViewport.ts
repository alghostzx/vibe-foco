import { useCallback, useEffect, useState } from 'react';

export interface ViewportMetrics {
  width: number;
  height: number;
  offsetTop: number;
  aspectRatio: number;
  keyboardOpen: boolean;
  isShortViewport: boolean;
}

let lastMeasuredWidth = 0;
let maxHeightForOrientation = 0;

function readViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 720,
      offsetTop: 0,
      aspectRatio: 16 / 9,
      keyboardOpen: false,
      isShortViewport: false,
    };
  }
  const vv = window.visualViewport;
  const innerW = window.innerWidth || 1280;
  const innerH = window.innerHeight || 720;
  const width = Math.round(vv ? Math.min(innerW, vv.width) : innerW);
  const height = Math.round(vv ? Math.min(innerH, vv.height) : innerH);
  const offsetTop = Math.max(0, Math.round(vv?.offsetTop ?? 0));

  // Reset baseline on orientation/width change; track tallest seen height so
  // keyboard detection works even when interactive-widget=resizes-content shrinks innerHeight.
  if (Math.abs(width - lastMeasuredWidth) > 40) {
    lastMeasuredWidth = width;
    maxHeightForOrientation = Math.max(innerH, height);
  } else {
    maxHeightForOrientation = Math.max(maxHeightForOrientation, innerH, height);
  }
  const keyboardOpen = maxHeightForOrientation - height > 120;

  return {
    width,
    height,
    offsetTop,
    aspectRatio: height > 0 ? width / height : 16 / 9,
    keyboardOpen,
    isShortViewport: height < 560,
  };
}

export function syncViewportCssVars(): ViewportMetrics {
  const next = readViewportMetrics();
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--app-vh', `${next.height}px`);
    document.documentElement.style.setProperty('--app-vw', `${next.width}px`);
    document.documentElement.style.setProperty('--app-offset-top', `${next.offsetTop}px`);
  }
  return next;
}

/**
 * Tracks real visible viewport dimensions (reacting to mobile virtual keyboard
 * show/hide via `visualViewport` — including Firefox Android fullscreen async IME
 * animations — and TV screen-mirroring resizes).
 */
export function useViewportMetrics(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => readViewportMetrics());

  useEffect(() => {
    let timeouts: number[] = [];

    const clearPending = () => {
      for (const id of timeouts) window.clearTimeout(id);
      timeouts = [];
    };

    const sync = () => {
      const next = syncViewportCssVars();
      setMetrics((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.offsetTop === next.offsetTop &&
        prev.keyboardOpen === next.keyboardOpen &&
        prev.isShortViewport === next.isShortViewport
          ? prev
          : next,
      );
    };

    const syncDelayed = () => {
      clearPending();
      sync();
      for (const delay of [120, 320, 550]) {
        const id = window.setTimeout(sync, delay);
        timeouts.push(id);
      }
    };

    const onFullscreenChange = () => {
      maxHeightForOrientation = 0;
      lastMeasuredWidth = 0;
      syncDelayed();
    };

    sync();

    const vv = window.visualViewport;
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', syncDelayed);
    window.addEventListener('focusin', syncDelayed);
    window.addEventListener('focusout', syncDelayed);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);

    return () => {
      clearPending();
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', syncDelayed);
      window.removeEventListener('focusin', syncDelayed);
      window.removeEventListener('focusout', syncDelayed);
      document.removeEventListener('fullscreenchange', syncDelayed);
      document.removeEventListener('webkitfullscreenchange', syncDelayed);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
    };
  }, []);

  return metrics;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/**
 * Strictly checks whether Element Fullscreen API actually works in the current browser.
 * - Always false on iPhone/iPod (iOS WebKit blocks non-video fullscreen across Safari/Chrome/Firefox).
 * - Respects explicit `fullscreenEnabled === false` / `webkitFullscreenEnabled === false`
 *   even when a browser exposes stub `requestFullscreen` / `webkitRequestFullscreen` methods.
 */
export function isFullscreenApiSupported(): boolean {
  if (typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /iPhone|iPod/i.test(navigator.userAgent || '')) {
    return false;
  }

  const doc = document as WebkitDocument;
  const root = document.documentElement as WebkitHTMLElement | null;
  const hasMethod =
    typeof root?.requestFullscreen === 'function' ||
    typeof root?.webkitRequestFullscreen === 'function';
  if (!hasMethod) return false;

  const hasStdFlag = typeof doc.fullscreenEnabled === 'boolean';
  const hasWebkitFlag = typeof doc.webkitFullscreenEnabled === 'boolean';
  if (hasStdFlag || hasWebkitFlag) {
    return doc.fullscreenEnabled === true || doc.webkitFullscreenEnabled === true;
  }

  return true;
}

export function useFullscreen(): {
  isFullscreen: boolean;
  isSupported: boolean;
  toggleFullscreen: () => Promise<void>;
} {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getFullscreenElement()));
  const isSupported = isFullscreenApiSupported();

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
      syncViewportCssVars();
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    const doc = document as WebkitDocument;
    const root = document.documentElement as WebkitHTMLElement;
    try {
      if (getFullscreenElement()) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      }
    } catch {
      // Ignore user-gesture or browser policy denials gracefully
    } finally {
      window.setTimeout(syncViewportCssVars, 150);
      window.setTimeout(syncViewportCssVars, 400);
    }
  }, []);

  return { isFullscreen, isSupported, toggleFullscreen };
}
