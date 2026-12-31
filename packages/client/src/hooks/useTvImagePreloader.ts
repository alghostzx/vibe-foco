import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildImageVariantUrl,
  type ClientRoomSnapshot,
  type ImageAsset,
  type ImageVariant,
  type TvImageQuality,
  type TvPreloadStatus,
} from '@vibe-foco/shared';

interface CacheEntry {
  id: string;
  variant: ImageVariant;
  url: string;
  objectUrl: string | null;
  decodedImage: HTMLImageElement | null;
  status: 'loading' | 'ready' | 'error';
  percent: number;
}

export interface TvImagePreloaderState {
  status: TvPreloadStatus;
  resolvedVariant: ImageVariant;
  /** Returns the preloaded blob objectUrl if ready, or the variant-resolved HTTP url */
  resolveSrc: (imageId: string | null | undefined, fallbackUrl: string | null | undefined) => string | null;
  /** True when the given imageId is downloaded and decoded in TV memory */
  isReady: (imageId: string | null | undefined) => boolean;
  /** Download + decode progress (0..100) for the given imageId */
  getPercent: (imageId: string | null | undefined) => number;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

export interface TvHardwareSignals {
  screenWidth: number;
  innerWidth: number;
  devicePixelRatio: number;
  deviceMemory?: number;
  hardwareConcurrency?: number;
  userAgent?: string;
  saveData?: boolean;
  effectiveType?: string;
}

export const SMART_TV_UA_PATTERN =
  /(?:Tizen|Web0S|webOS|SMART-TV|SmartTV|BRAVIA|NetCast|VIDAA|HbbTV|Viera|PhilipsTV|PHILIPS|AFT[A-Z0-9]|CrKey|Roku|AppleTV|Android\s*TV|GoogleTV|MIBOX|SHIELD|Opera\s*TV|Large\s*Screen|PlayStation|Xbox)/i;

export function readBrowserHardwareSignals(): TvHardwareSignals {
  if (typeof window === 'undefined') {
    return { screenWidth: 1920, innerWidth: 1920, devicePixelRatio: 1 };
  }
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: NetworkInformationLike;
  };
  return {
    screenWidth: window.screen?.width ?? 0,
    innerWidth: window.innerWidth || 1280,
    devicePixelRatio: window.devicePixelRatio || 1,
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    userAgent: nav.userAgent,
    saveData: nav.connection?.saveData,
    effectiveType: nav.connection?.effectiveType,
  };
}

/**
 * Detects Smart TV browsers or very constrained hardware where TV Performance Mode
 * should activate automatically (unless explicitly overridden by the Host).
 */
export function detectSmartTvBrowser(
  signals: Partial<TvHardwareSignals> = readBrowserHardwareSignals(),
): boolean {
  const ua =
    signals.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (ua && SMART_TV_UA_PATTERN.test(ua)) {
    return true;
  }
  if (typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 2) {
    return true;
  }
  if (typeof signals.hardwareConcurrency === 'number' && signals.hardwareConcurrency <= 2) {
    return true;
  }
  return false;
}

/**
 * Resolves the effective TV image variant and whether RAM-saving preload windowing
 * should be enabled (max 2 upcoming scenes on eco / low-RAM / slow connections / Smart TVs).
 *
 * IMPORTANT: In 'auto' mode, the image resolution variant is decided EXCLUSIVELY by the
 * TV viewport/screen resolution — never downgraded due to low RAM, Smart TV UA, or network.
 */
export function resolveTvImageProfile(
  quality: TvImageQuality | undefined,
  signals: TvHardwareSignals = readBrowserHardwareSignals(),
): { variant: ImageVariant; lowMemoryMode: boolean } {
  const slowNet = Boolean(
    signals.saveData ||
      (signals.effectiveType && ['slow-2g', '2g', '3g'].includes(signals.effectiveType)),
  );
  const lowRam = typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 2;
  const isSmartTv = detectSmartTvBrowser(signals);
  const lowMemoryMode = quality === 'eco' || slowNet || lowRam || isSmartTv;

  if (quality && quality !== 'auto') {
    return {
      variant: quality,
      lowMemoryMode,
    };
  }

  const baseW = Math.max(signals.screenWidth, signals.innerWidth);
  const effectiveWidth = baseW * Math.min(Math.max(signals.devicePixelRatio, 1), 2);
  if (effectiveWidth <= 1366) {
    return { variant: 'eco', lowMemoryMode };
  }
  if (effectiveWidth <= 2200) {
    return { variant: 'hd', lowMemoryMode };
  }
  return { variant: 'uhd', lowMemoryMode };
}

const EMPTY_STATUS: TvPreloadStatus = {
  activeImageId: null,
  activePercent: 100,
  activeReady: true,
  preloadedCount: 0,
  totalSelectedCount: 0,
  resolvedVariant: 'hd',
};

const LOW_MEMORY_MAX_AHEAD = 2;

async function decodeImageUrl(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  if (typeof img.decode === 'function') {
    try {
      await img.decode();
      return img;
    } catch {
      // Fallback to standard load event when decode() is unsupported/aborted
    }
  }
  await new Promise<void>((resolve) => {
    if (img.complete) {
      resolve();
      return;
    }
    const done = () => {
      img.onload = null;
      img.onerror = null;
      resolve();
    };
    img.onload = done;
    img.onerror = done;
  });
  return img;
}

async function fetchAndDecodeImage(
  asset: ImageAsset,
  targetUrl: string,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<{ objectUrl: string | null; decodedImage: HTMLImageElement | null }> {
  if (
    typeof fetch !== 'function' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    onProgress(100);
    return { objectUrl: null, decodedImage: null };
  }

  const res = await fetch(targetUrl, { signal, credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const contentLengthHeader = res.headers.get('content-length');
  const totalBytes =
    (contentLengthHeader ? Number(contentLengthHeader) : 0) || asset.sizeBytes || 0;

  let blob: Blob;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let receivedBytes = 0;
    let lastEmitAt = 0;
    let lastPercent = 0;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        receivedBytes += value.byteLength;
        const now = Date.now();
        if (totalBytes > 0) {
          const pct = Math.min(92, Math.max(1, Math.round((receivedBytes / totalBytes) * 92)));
          if (pct >= lastPercent + 3 || now - lastEmitAt >= 90) {
            lastPercent = pct;
            lastEmitAt = now;
            onProgress(pct);
          }
        } else if (now - lastEmitAt >= 120) {
          lastPercent = Math.min(85, lastPercent + 10);
          lastEmitAt = now;
          onProgress(lastPercent);
        }
      }
    }
    const contentType = res.headers.get('content-type') || 'image/webp';
    blob = new Blob(chunks, { type: contentType });
  } else {
    onProgress(60);
    blob = await res.blob();
  }

  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress(95);
  const objectUrl = URL.createObjectURL(blob);
  const decodedImage = await decodeImageUrl(objectUrl);

  if (signal.aborted) {
    URL.revokeObjectURL(objectUrl);
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress(100);
  return { objectUrl, decodedImage };
}

/**
 * Adaptive high-resolution image preloader for TV mode:
 * - Resolves effective variant (eco/hd/uhd/original) from Host settings + TV screen/network.
 * - Immediately prioritizes and streams the active round's image with byte-level
 *   progress + GPU decode as soon as the match enters ROUND_PREP.
 * - Sequentially preloads remaining selected scenes in background (capped at 2 ahead
 *   in eco / low-RAM / saveData mode so weaker TVs never run out of memory).
 * - Evicts and revokes object URLs for already-played images.
 */
export function useTvImagePreloader(
  snapshot: ClientRoomSnapshot | null,
  onStatusChange?: (status: TvPreloadStatus) => void,
): TvImagePreloaderState {
  const cacheRef = useRef<Map<string, CacheEntry>>(new Map());
  const activeRunIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const qualitySetting = snapshot?.settings.tvImageQuality ?? 'auto';
  const profile = resolveTvImageProfile(qualitySetting);
  const resolvedVariant = profile.variant;
  const lowMemoryMode = profile.lowMemoryMode;

  const [, setVersion] = useState(0);
  const [status, setStatus] = useState<TvPreloadStatus>({
    ...EMPTY_STATUS,
    resolvedVariant,
  });
  const lastReportedRef = useRef<string>('');

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const resolvedVariantRef = useRef<ImageVariant>(resolvedVariant);
  resolvedVariantRef.current = resolvedVariant;

  const computeAndPublishStatus = useCallback(() => {
    const snap = snapshotRef.current;
    const variant = resolvedVariantRef.current;
    if (!snap || snap.phase === 'LOBBY' || snap.phase === 'GAME_OVER') {
      setStatus({ ...EMPTY_STATUS, resolvedVariant: variant });
      return;
    }

    const selectedSet = new Set(snap.settings.selectedImageIds);
    const activeId = snap.currentRound?.imageId ?? null;
    const activeEntry = activeId ? cacheRef.current.get(activeId) : undefined;

    let preloadedCount = 0;
    for (const id of selectedSet) {
      const entry = cacheRef.current.get(id);
      if (entry?.status === 'ready' && entry.variant === variant) {
        preloadedCount += 1;
      }
    }

    const activeMatchesVariant = activeEntry?.variant === variant;
    const next: TvPreloadStatus = {
      activeImageId: activeId,
      activePercent: activeId ? (activeMatchesVariant ? activeEntry?.percent ?? 0 : 0) : 100,
      activeReady: activeId
        ? Boolean(activeMatchesVariant && (activeEntry?.status === 'ready' || activeEntry?.status === 'error'))
        : true,
      preloadedCount,
      totalSelectedCount: selectedSet.size,
      resolvedVariant: variant,
    };

    setStatus(next);
    const key = `${next.activeImageId}:${next.activePercent}:${next.activeReady}:${next.preloadedCount}:${next.totalSelectedCount}:${next.resolvedVariant}`;
    if (key !== lastReportedRef.current) {
      lastReportedRef.current = key;
      onStatusChangeRef.current?.(next);
    }
  }, []);

  const clearCache = useCallback(() => {
    for (const entry of cacheRef.current.values()) {
      if (entry.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(entry.objectUrl);
      }
    }
    cacheRef.current.clear();
    lastReportedRef.current = '';
    lastActiveImageIdRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearCache();
    };
  }, [clearCache]);

  const roomCode = snapshot?.code ?? null;
  const phase = snapshot?.phase ?? null;
  const activeImageId = snapshot?.currentRound?.imageId ?? null;
  const lastActiveImageIdRef = useRef<string | null>(null);
  if (activeImageId) {
    lastActiveImageIdRef.current = activeImageId;
  }
  const effectiveActiveImageId =
    activeImageId ??
    (phase === 'COUNTDOWN' || phase === 'PAUSED' || phase === 'GRACE_PERIOD'
      ? lastActiveImageIdRef.current
      : null);
  const selectedIdsKey = snapshot?.settings.selectedImageIds.join(',') ?? '';
  const usedIdsKey = snapshot?.usedImageIds.join(',') ?? '';
  const shouldPreload = Boolean(roomCode && phase && phase !== 'LOBBY' && phase !== 'GAME_OVER');

  useEffect(() => {
    const snap = snapshotRef.current;

    if (!snap || !roomCode || !shouldPreload) {
      abortRef.current?.abort();
      clearCache();
      setStatus({ ...EMPTY_STATUS, resolvedVariant });
      return;
    }

    // Evict played images (except the active/paused/grace round image!) or outdated quality variants
    const usedSet = new Set(snap.usedImageIds);
    for (const [id, entry] of cacheRef.current.entries()) {
      if ((usedSet.has(id) && id !== effectiveActiveImageId) || entry.variant !== resolvedVariant) {
        if (entry.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(entry.objectUrl);
        }
        cacheRef.current.delete(id);
      }
    }

    const assetMap = new Map(snap.availableImages.map((img) => [img.id, img]));

    // Build priority queue: active round image FIRST, then upcoming unused selected images
    const queue: ImageAsset[] = [];
    const seen = new Set<string>();

    if (effectiveActiveImageId) {
      const activeAsset = assetMap.get(effectiveActiveImageId);
      if (activeAsset) {
        queue.push(activeAsset);
        seen.add(activeAsset.id);
      }
    }

    let upcomingAdded = 0;
    for (const id of snap.settings.selectedImageIds) {
      if (seen.has(id) || usedSet.has(id)) continue;
      if (lowMemoryMode && upcomingAdded >= LOW_MEMORY_MAX_AHEAD) break;
      const asset = assetMap.get(id);
      if (asset) {
        queue.push(asset);
        seen.add(id);
        upcomingAdded += 1;
      }
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++activeRunIdRef.current;

    computeAndPublishStatus();

    const runQueue = async () => {
      for (const asset of queue) {
        if (controller.signal.aborted || runId !== activeRunIdRef.current) return;

        const existing = cacheRef.current.get(asset.id);
        if (existing?.status === 'ready' && existing.variant === resolvedVariant) continue;

        const targetUrl = buildImageVariantUrl(asset.url, resolvedVariant);
        const entry: CacheEntry = {
          id: asset.id,
          variant: resolvedVariant,
          url: targetUrl,
          objectUrl: null,
          decodedImage: null,
          status: 'loading',
          percent: existing?.variant === resolvedVariant ? existing.percent : 2,
        };
        cacheRef.current.set(asset.id, entry);
        computeAndPublishStatus();

        try {
          const { objectUrl, decodedImage } = await fetchAndDecodeImage(
            asset,
            targetUrl,
            (pct) => {
              if (controller.signal.aborted || runId !== activeRunIdRef.current) return;
              const cur = cacheRef.current.get(asset.id);
              if (cur && cur.status === 'loading' && cur.variant === resolvedVariant) {
                cur.percent = pct;
                computeAndPublishStatus();
              }
            },
            controller.signal,
          );

          if (controller.signal.aborted || runId !== activeRunIdRef.current) {
            if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
              URL.revokeObjectURL(objectUrl);
            }
            return;
          }

          cacheRef.current.set(asset.id, {
            id: asset.id,
            variant: resolvedVariant,
            url: targetUrl,
            objectUrl,
            decodedImage,
            status: 'ready',
            percent: 100,
          });
          setVersion((v) => v + 1);
          computeAndPublishStatus();
        } catch (err) {
          if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          cacheRef.current.set(asset.id, {
            id: asset.id,
            variant: resolvedVariant,
            url: targetUrl,
            objectUrl: null,
            decodedImage: null,
            status: 'error',
            percent: 100,
          });
          setVersion((v) => v + 1);
          computeAndPublishStatus();
        }
      }
    };

    void runQueue();

    return () => {
      controller.abort();
    };
  }, [
    roomCode,
    shouldPreload,
    effectiveActiveImageId,
    selectedIdsKey,
    usedIdsKey,
    resolvedVariant,
    lowMemoryMode,
    clearCache,
    computeAndPublishStatus,
  ]);

  const resolveSrc = useCallback(
    (imageId: string | null | undefined, fallbackUrl: string | null | undefined): string | null => {
      if (!imageId && !fallbackUrl) return null;
      if (imageId) {
        const entry = cacheRef.current.get(imageId);
        if (entry?.status === 'ready' && entry.variant === resolvedVariantRef.current && entry.objectUrl) {
          return entry.objectUrl;
        }
      }
      if (!fallbackUrl) return null;
      return buildImageVariantUrl(fallbackUrl, resolvedVariantRef.current);
    },
    [],
  );

  const isReady = useCallback((imageId: string | null | undefined): boolean => {
    if (!imageId) return true;
    const entry = cacheRef.current.get(imageId);
    if (!entry || entry.variant !== resolvedVariantRef.current) return false;
    return entry.status === 'ready' || entry.status === 'error';
  }, []);

  const getPercent = useCallback((imageId: string | null | undefined): number => {
    if (!imageId) return 100;
    const entry = cacheRef.current.get(imageId);
    if (!entry || entry.variant !== resolvedVariantRef.current) return 0;
    return entry.percent;
  }, []);

  return { status, resolvedVariant, resolveSrc, isReady, getPercent };
}
