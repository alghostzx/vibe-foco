/**
 * Lightweight sliding-window rate limiter used for Socket.IO actions
 * (anti brute-force on room codes, anti-flood on word submissions and emotes).
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxHits: number,
    private readonly windowMs: number,
  ) {}

  consume(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (list.length >= this.maxHits) {
      const oldest = list[0]!;
      this.hits.set(key, list);
      return {
        allowed: false,
        retryAfterMs: Math.max(1, oldest + this.windowMs - now),
      };
    }

    list.push(now);
    this.hits.set(key, list);
    return { allowed: true, retryAfterMs: 0 };
  }

  prune(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, list] of this.hits.entries()) {
      const filtered = list.filter((ts) => ts > cutoff);
      if (filtered.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, filtered);
      }
    }
  }

  clear(): void {
    this.hits.clear();
  }
}
