const SMART_TV_LEGACY_UA =
  /(?:Tizen|Web0S|webOS|NetCast|HbbTV|Viera|SMART-TV|SmartTV|Opera\s*TV|Presto)/i;

/**
 * Returns true when the browser cannot render the modern Vite ES2020+ / Tailwind CSS v4
 * bundle (which requires CSS Cascade Layers @layer [Chrome 99+], oklch()/color-mix()
 * [Chrome 111+ / Firefox 113+ / Safari 16.2+], and ES2020 syntax [Chrome 80+]).
 */
export function isAncientBrowserUserAgent(
  userAgent: string | undefined,
  isExplicitTvRoute: boolean,
): boolean {
  if (!userAgent) return false;

  // Don't hijack older mobile phones (iOS or Android Mobile) visiting `/` just to join as a player
  const isIosMobile = /(?:iPhone|iPad|iPod)/i.test(userAgent);
  const isAndroidMobile = /Android/i.test(userAgent) && /Mobile/i.test(userAgent);
  if ((isIosMobile || isAndroidMobile) && !isExplicitTvRoute) {
    return false;
  }

  const chromeMatch = /(?:Chrome|CriOS|Chromium)\/(\d+)/i.exec(userAgent);
  if (chromeMatch) {
    const major = Number.parseInt(chromeMatch[1]!, 10);
    return Number.isFinite(major) && major > 0 && major < 111;
  }

  const firefoxMatch = /Firefox\/(\d+)/i.exec(userAgent);
  if (firefoxMatch) {
    const major = Number.parseInt(firefoxMatch[1]!, 10);
    return Number.isFinite(major) && major > 0 && major < 113;
  }

  const safariMatch = /Version\/(\d+)(?:\.(\d+))?.*Safari/i.exec(userAgent);
  if (safariMatch && !/Android/i.test(userAgent)) {
    const major = Number.parseInt(safariMatch[1]!, 10);
    const minor = safariMatch[2] ? Number.parseInt(safariMatch[2], 10) : 0;
    if (Number.isFinite(major) && (major < 16 || (major === 16 && minor < 2))) {
      return true;
    }
    return false;
  }

  // Legacy Smart TV browsers that omit Chrome version tokens entirely
  if (SMART_TV_LEGACY_UA.test(userAgent)) {
    return true;
  }

  return false;
}

/**
 * Maps TV-eligible entry paths (`/`, `/tv`, `/tv/:code`) to `/tv-ancient` (or `/tv-ancient/:code`)
 * when an incompatible legacy browser is detected. Returns null for modern browsers or player/admin routes.
 */
export function resolveAncientTvRedirect(
  rawUrl: string,
  userAgent: string | undefined,
): string | null {
  const pathname = (rawUrl.split('?')[0] || '/').replace(/\/+$/, '') || '/';

  if (pathname === '/') {
    return isAncientBrowserUserAgent(userAgent, false) ? '/tv-ancient' : null;
  }

  if (pathname === '/tv') {
    return isAncientBrowserUserAgent(userAgent, true) ? '/tv-ancient' : null;
  }

  const tvCodeMatch = /^\/tv\/([a-zA-Z0-9]{6})$/.exec(pathname);
  if (tvCodeMatch) {
    return isAncientBrowserUserAgent(userAgent, true)
      ? `/tv-ancient/${tvCodeMatch[1]!.toUpperCase()}`
      : null;
  }

  return null;
}
