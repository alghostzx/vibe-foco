import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientRoomSnapshot, ImageAsset, TvPreloadStatus } from '@vibe-foco/shared';

interface CacheEntry {
  id: string;
  url: string;
  objectUrl: string | null;
  decodedImage: HTMLImageElement | null;
  status: 'loading' | 'ready' | 'error';
  percent: number;
}

export interface TvImagePreloaderState {
  status: TvPreloadStatus;
  /** Returns the preloaded blob objectUrl if ready, or the fallback HTTP url */
  resolveSrc: (imageId: string | null | undefined, fallbackUrl: string | null | undefined) => string | null;
  /** True when the given imageId is downloaded and decoded in TV memory */
  isReady: (imageId: string | null | undefined) => boolean;
  /** Download + decode progress (0..100) for the given imageId */
  getPercent: (imageId: string | null | undefined) => number;
}

const EMPTY_STATUS: TvPreloadStatus = {
  activeImageId: null,
  activePercent: 100,
  activeReady: true,
  preloadedCount: 0,
  totalSelectedCount: 0,
};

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
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<{ objectUrl: string | null; decodedImage: HTMLImageElement | null }> {
  // Gracefully support non-browser / jsdom environments where createObjectURL or fetch may not exist
  if (typeof fetch !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    onProgress(100);
    return { objectUrl: null, decodedImage: null };
  }

  const res = await fetch(asset.url, { signal, credentials: 'same-origin' });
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
    const contentType = res.headers.get('content-type') || 'image/jpeg';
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
 * Progressive high-resolution image preloader for TV mode:
 * - Immediately prioritizes and streams the active round's image with byte-level
 *   progress + GPU decode as soon as the match enters ROUND_PREP.
 * - Sequentially preloads the remaining selected pool images in the background
 *   during rounds and reviews without saturating bandwidth.
 * - Releases object URLs for already-played images to keep TV RAM bounded.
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

  const [, setVersion] = useState(0);
  const [status, setStatus] = useState<TvPreloadStatus>(EMPTY_STATUS);
  const lastReportedRef = useRef<string>('');

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const computeAndPublishStatus = useCallback(() => {
    const snap = snapshotRef.current;
    if (!snap || snap.phase === 'LOBBY' || snap.phase === 'GAME_OVER') {
      setStatus(EMPTY_STATUS);
      return;
    }

    const selectedSet = new Set(snap.settings.selectedImageIds);
    const activeId = snap.currentRound?.imageId ?? null;
    const activeEntry = activeId ? cacheRef.current.get(activeId) : undefined;

    let preloadedCount = 0;
    for (const id of selectedSet) {
      if (cacheRef.current.get(id)?.status === 'ready') {
        preloadedCount += 1;
      }
    }

    const next: TvPreloadStatus = {
      activeImageId: activeId,
      activePercent: activeId ? (activeEntry?.percent ?? 0) : 100,
      activeReady: activeId ? activeEntry?.status === 'ready' || activeEntry?.status === 'error' : true,
      preloadedCount,
      totalSelectedCount: selectedSet.size,
    };

    setStatus(next);
    const key = `${next.activeImageId}:${next.activePercent}:${next.activeReady}:${next.preloadedCount}:${next.totalSelectedCount}`;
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
  }, []);

  // Revoke everything on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearCache();
    };
  }, [clearCache]);

  const roomCode = snapshot?.code ?? null;
  const phase = snapshot?.phase ?? null;
  const activeImageId = snapshot?.currentRound?.imageId ?? null;
  const selectedIdsKey = snapshot?.settings.selectedImageIds.join(',') ?? '';
  const usedIdsKey = snapshot?.usedImageIds.join(',') ?? '';

  useEffect(() => {
    const snap = snapshotRef.current;

    // Reset cache when returning to LOBBY or closing room
    if (!snap || !roomCode || phase === 'LOBBY' || phase === 'GAME_OVER') {
      abortRef.current?.abort();
      clearCache();
      setStatus(EMPTY_STATUS);
      return;
    }

    // Evict already-played images that are no longer needed on screen (keep current round image!)
    const usedSet = new Set(snap.usedImageIds);
    for (const [id, entry] of cacheRef.current.entries()) {
      if (usedSet.has(id) && id !== activeImageId) {
        if (entry.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(entry.objectUrl);
        }
        cacheRef.current.delete(id);
      }
    }

    const assetMap = new Map(snap.availableImages.map((img) => [img.id, img]));

    // Build priority queue: active round image FIRST, then remaining unused selected images
    const queue: ImageAsset[] = [];
    const seen = new Set<string>();

    if (activeImageId) {
      const activeAsset = assetMap.get(activeImageId);
      if (activeAsset) {
        queue.push(activeAsset);
        seen.add(activeAsset.id);
      }
    }

    for (const id of snap.settings.selectedImageIds) {
      if (seen.has(id) || usedSet.has(id)) continue;
      const asset = assetMap.get(id);
      if (asset) {
        queue.push(asset);
        seen.add(id);
      }
    }

    // Cancel any previous sequential loop and start with fresh priority order
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++activeRunIdRef.current;

    computeAndPublishStatus();

    const runQueue = async () => {
      for (const asset of queue) {
        if (controller.signal.aborted || runId !== activeRunIdRef.current) return;

        const existing = cacheRef.current.get(asset.id);
        if (existing?.status === 'ready') continue;

        const entry: CacheEntry = {
          id: asset.id,
          url: asset.url,
          objectUrl: null,
          decodedImage: null,
          status: 'loading',
          percent: existing?.percent ?? 2,
        };
        cacheRef.current.set(asset.id, entry);
        computeAndPublishStatus();

        try {
          const { objectUrl, decodedImage } = await fetchAndDecodeImage(
            asset,
            (pct) => {
              if (controller.signal.aborted || runId !== activeRunIdRef.current) return;
              const cur = cacheRef.current.get(asset.id);
              if (cur && cur.status === 'loading') {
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
            url: asset.url,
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
          // On fetch error, fall back to letting <img> load the HTTP URL normally
          cacheRef.current.set(asset.id, {
            id: asset.id,
            url: asset.url,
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
  }, [roomCode, phase, activeImageId, selectedIdsKey, usedIdsKey, clearCache, computeAndPublishStatus]);

  const resolveSrc = useCallback(
    (imageId: string | null | undefined, fallbackUrl: string | null | undefined): string | null => {
      if (!imageId && !fallbackUrl) return null;
      if (imageId) {
        const entry = cacheRef.current.get(imageId);
        if (entry?.status === 'ready' && entry.objectUrl) {
          return entry.objectUrl;
        }
      }
      return fallbackUrl ?? null;
    },
    [],
  );

  const isReady = useCallback((imageId: string | null | undefined): boolean => {
    if (!imageId) return true;
    const entry = cacheRef.current.get(imageId);
    return entry?.status === 'ready' || entry?.status === 'error';
  }, []);

  const getPercent = useCallback((imageId: string | null | undefined): number => {
    if (!imageId) return 100;
    return cacheRef.current.get(imageId)?.percent ?? 0;
  }, []);

  return { status, resolveSrc, isReady, getPercent };
}
