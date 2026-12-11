export interface RateLimitConfig {
  /** Sliding window duration in milliseconds. */
  windowMs: number;
  /** Maximum number of allowed requests within the window. */
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(key: string): void;
  clear(): void;
}

const MAX_TRACKED_KEYS = 10_000;

/**
 * Creates an in-memory sliding-window rate limiter.
 */
export function createRateLimiter(
  config: RateLimitConfig
): SlidingWindowRateLimiter {
  if (config.windowMs <= 0) {
    throw new Error("windowMs must be greater than 0");
  }
  if (config.maxRequests <= 0) {
    throw new Error("maxRequests must be greater than 0");
  }

  const buckets = new Map<string, number[]>();

  function pruneStaleKeys(cutoff: number): void {
    if (buckets.size < MAX_TRACKED_KEYS) {
      return;
    }
    for (const [key, timestamps] of buckets.entries()) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        buckets.delete(key);
      }
    }
  }

  return {
    check(key: string, now: number = Date.now()): RateLimitResult {
      const cutoff = now - config.windowMs;
      const existing = buckets.get(key) ?? [];

      // Keep only timestamps strictly inside the active sliding window.
      let firstValidIdx = 0;
      while (
        firstValidIdx < existing.length &&
        existing[firstValidIdx] <= cutoff
      ) {
        firstValidIdx++;
      }
      const active =
        firstValidIdx > 0 ? existing.slice(firstValidIdx) : existing;

      if (active.length >= config.maxRequests) {
        const oldestInWindow = active[0];
        const resetAt = oldestInWindow + config.windowMs;
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((resetAt - now) / 1000)
        );
        buckets.set(key, active);
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfterSeconds,
        };
      }

      const updated = [...active, now];
      buckets.set(key, updated);
      pruneStaleKeys(cutoff);

      const oldestInWindow = updated[0];
      return {
        allowed: true,
        remaining: Math.max(0, config.maxRequests - updated.length),
        resetAt: oldestInWindow + config.windowMs,
        retryAfterSeconds: 0,
      };
    },

    reset(key: string): void {
      buckets.delete(key);
    },

    clear(): void {
      buckets.clear();
    },
  };
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __parkshineRateLimiters?: Map<string, SlidingWindowRateLimiter>;
};

const limiterRegistry =
  globalForRateLimit.__parkshineRateLimiters ??
  new Map<string, SlidingWindowRateLimiter>();

if (!globalForRateLimit.__parkshineRateLimiters) {
  globalForRateLimit.__parkshineRateLimiters = limiterRegistry;
}

/**
 * Shared sliding-window rate limiter keyed by namespace + window config.
 */
export function checkRateLimit(
  namespace: string,
  key: string,
  config: RateLimitConfig,
  now?: number
): RateLimitResult {
  const limiterKey = `${namespace}:${config.windowMs}:${config.maxRequests}`;
  let limiter = limiterRegistry.get(limiterKey);
  if (!limiter) {
    limiter = createRateLimiter(config);
    limiterRegistry.set(limiterKey, limiter);
  }
  return limiter.check(key, now);
}
