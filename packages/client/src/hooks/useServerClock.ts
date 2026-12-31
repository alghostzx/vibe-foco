import { useEffect, useRef, useState } from 'react';

/**
 * Estimates the current server timestamp (epoch ms) from `snapshot.serverNow`
 * so countdown timers stay accurate even when a TV or phone clock is skewed.
 */
export function useServerClock(serverNow: number | undefined, tickMs = 200): number {
  const offsetRef = useRef<number>(
    typeof serverNow === 'number' && Number.isFinite(serverNow) ? serverNow - Date.now() : 0,
  );
  const [estimatedNow, setEstimatedNow] = useState<number>(
    () => Date.now() + offsetRef.current,
  );

  useEffect(() => {
    if (typeof serverNow === 'number' && Number.isFinite(serverNow)) {
      const nextOffset = serverNow - Date.now();
      offsetRef.current = nextOffset;
      setEstimatedNow(Date.now() + nextOffset);
    }
  }, [serverNow]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setEstimatedNow(Date.now() + offsetRef.current);
    }, tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);

  return estimatedNow;
}
