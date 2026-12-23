/**
 * Per-IP rate limiting with token buckets.
 *
 *  - connections: PROXY_RATE_CONN_PER_MIN (default 30) new sessions per minute
 *  - inbound bytes: PROXY_RATE_BYTES_PER_MIN (default 10 MiB = 10485760) bytes
 *    per minute received from the client (payload bytes, channel tag excluded)
 *
 * Each limit is a token bucket with capacity = the per-minute limit (a fresh
 * client may burst the full limit once) refilled continuously at limit/60 per
 * second. Setting a limit to 0 (or a negative value) disables it.
 *
 * A connection-rate violation rejects the `connect` message and closes the
 * WebSocket (1008). A byte-rate violation closes the active session(s) and the
 * WebSocket with an error message.
 */

function envNum(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

export const CONN_LIMIT_PER_MIN = envNum('PROXY_RATE_CONN_PER_MIN', 30);
export const BYTES_LIMIT_PER_MIN = envNum('PROXY_RATE_BYTES_PER_MIN', 10 * 1024 * 1024);

export type RateResult = { ok: true } | { ok: false; reason: string };

class TokenBucket {
  private tokens: number;
  private last = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
  ) {
    this.tokens = capacity;
  }

  tryTake(n: number): boolean {
    if (this.capacity <= 0) return true; // disabled
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec);
    this.last = now;
    if (this.tokens >= n) {
      this.tokens -= n;
      return true;
    }
    return false;
  }

  msSinceTouch(): number {
    return Date.now() - this.last;
  }
}

class RateLimiter {
  private readonly connBuckets = new Map<string, TokenBucket>();
  private readonly byteBuckets = new Map<string, TokenBucket>();

  tryAcquireConnection(ip: string): RateResult {
    if (CONN_LIMIT_PER_MIN <= 0) return { ok: true };
    let bucket = this.connBuckets.get(ip);
    if (!bucket) {
      bucket = new TokenBucket(CONN_LIMIT_PER_MIN, CONN_LIMIT_PER_MIN / 60);
      this.connBuckets.set(ip, bucket);
    }
    if (bucket.tryTake(1)) return { ok: true };
    return {
      ok: false,
      reason: `rate limit exceeded: more than ${CONN_LIMIT_PER_MIN} connections/min from ${ip}`,
    };
  }

  tryAcquireBytes(ip: string, n: number): RateResult {
    if (BYTES_LIMIT_PER_MIN <= 0) return { ok: true };
    let bucket = this.byteBuckets.get(ip);
    if (!bucket) {
      bucket = new TokenBucket(BYTES_LIMIT_PER_MIN, BYTES_LIMIT_PER_MIN / 60);
      this.byteBuckets.set(ip, bucket);
    }
    if (bucket.tryTake(n)) return { ok: true };
    return {
      ok: false,
      reason: `rate limit exceeded: inbound traffic over ${Math.round(BYTES_LIMIT_PER_MIN / 1024)}KB/min from ${ip}`,
    };
  }

  /** Drops buckets idle for > maxIdleMs (called from the tick). */
  prune(maxIdleMs = 120_000): void {
    for (const [ip, bucket] of this.connBuckets) {
      if (bucket.msSinceTouch() > maxIdleMs) this.connBuckets.delete(ip);
    }
    for (const [ip, bucket] of this.byteBuckets) {
      if (bucket.msSinceTouch() > maxIdleMs) this.byteBuckets.delete(ip);
    }
  }
}

export const rateLimiter = new RateLimiter();
