/**
 * Fixed-window rate limiter with an injectable clock so tests can exercise
 * windows without sleeping.
 *
 * Counters live in memory: one process, which matches how this server runs.
 * Keys combine route purpose + IP (and identifier where relevant) so one bad
 * actor can't lock everyone else out, and forgot-password can't be farmed per
 * address without also burning its per-IP budget.
 */

export interface LimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export interface RateLimiter {
  /** Record a hit against `key`; allowed=false while over `limit` in window. */
  consume(key: string, limit: number, windowMs: number): LimitResult
  /** Drop all counters (tests). */
  reset(): void
}

interface Bucket {
  count: number
  resetAt: number
}

export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, Bucket>()

  return {
    consume(key, limit, windowMs) {
      const current = now()
      let bucket = buckets.get(key)
      if (!bucket || bucket.resetAt <= current) {
        bucket = { count: 0, resetAt: current + windowMs }
        buckets.set(key, bucket)
      }
      bucket.count += 1
      // Opportunistic pruning so the map can't grow without bound.
      if (buckets.size > 10_000) {
        for (const [k, b] of buckets) if (b.resetAt <= current) buckets.delete(k)
      }
      const allowed = bucket.count <= limit
      return {
        allowed,
        remaining: Math.max(0, limit - bucket.count),
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - current) / 1000)),
      }
    },
    reset() {
      buckets.clear()
    },
  }
}