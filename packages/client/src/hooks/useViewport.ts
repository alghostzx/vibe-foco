import { useCallback, useEffect, useState } from 'react';

export interface ViewportMetrics {
  width: number;
  height: number;
  offsetTop: number;
  aspectRatio: number;
  keyboardOpen: boolean;
  isShortViewport: boolean;
}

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
  const width = Math.round(vv?.width ?? window.innerWidth);
  const height = Math.round(vv?.height ?? window.innerHeight);
  const offsetTop = Math.round(vv?.offsetTop ?? 0);
  const layoutHeight = window.innerHeight || height;
  const keyboardOpen = layoutHeight - height > 120;

  return {
    width,
    height,
    offsetTop,
    aspectRatio: height > 0 ? width / height : 16 / 9,
    keyboardOpen,
    isShortViewport: height < 560,
  };
}

/**
 * Tracks real visible viewport dimensions (reacting to mobile virtual keyboard
 * show/hide via `visualViewport` AND TV screen-mirroring resizes / fullscreen transitions)
 * and syncs `--app-vh` and `--app-vw` CSS custom properties on `<html>`.
 */
export function useViewportMetrics(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => readViewportMetrics());

  useEffect(() => {
    const sync = () => {
      const next = readViewportMetrics();
      setMetrics(next);
      document.documentElement.style.setProperty('--app-vh', `${next.height}px`);
      document.documentElement.style.setProperty('--app-vw', `${next.width}px`);
      document.documentElement.style.setProperty('--app-offset-top', `${next.offsetTop}px`);
    };

    sync();

    const vv = window.visualViewport;
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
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

export function useFullscreen(): {
  isFullscreen: boolean;
  isSupported: boolean;
  toggleFullscreen: () => Promise<void>;
} {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(getFullscreenElement()));

  const isSupported =
    typeof document !== 'undefined' &&
    Boolean(
      document.fullscreenEnabled ||
        (document as WebkitDocument).webkitFullscreenEnabled ||
        typeof document.documentElement?.requestFullscreen === 'function' ||
        typeof (document.documentElement as WebkitHTMLElement)?.webkitRequestFullscreen === 'function',
    );

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(getFullscreenElement()));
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
    }
  }, []);

  return { isFullscreen, isSupported, toggleFullscreen };
}
