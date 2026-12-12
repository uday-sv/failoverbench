import type { RateLimitSnapshot } from "../../shared/types.ts";

interface BucketRecord {
  clientKey: string;
  tokens: number;
  lastRefillMs: number;
  requestsUsed: number;
}

/**
 * Per-key token bucket rate limiter paired with a cumulative usage cap.
 *
 * Why both controls:
 * - The token bucket smooths short traffic bursts while enforcing a steady rate.
 * - The cumulative usage cap bounds total spend/requests per client key over
 *   the server process lifetime.
 *
 * All state is kept in memory and resets when the server restarts.
 */
export class TokenBucketLimiter {
  private readonly buckets = new Map<string, BucketRecord>();
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private readonly usageCap: number;

  constructor(options: { capacity: number; refillPerSecond: number; usageCap: number }) {
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
    this.usageCap = options.usageCap;
  }

  private getOrCreate(clientKey: string, nowMs: number): BucketRecord {
    const existing = this.buckets.get(clientKey);
    if (existing) {
      const elapsedSeconds = Math.max(0, (nowMs - existing.lastRefillMs) / 1000);
      existing.tokens = Math.min(this.capacity, existing.tokens + elapsedSeconds * this.refillPerSecond);
      existing.lastRefillMs = nowMs;
      return existing;
    }

    const created: BucketRecord = {
      clientKey,
      tokens: this.capacity,
      lastRefillMs: nowMs,
      requestsUsed: 0,
    };
    this.buckets.set(clientKey, created);
    return created;
  }

  public consume(
    clientKey: string,
    cost = 1,
    nowMs = Date.now(),
  ): { allowed: true; snapshot: RateLimitSnapshot } | { allowed: false; reason: "usage_cap" | "rate_limit"; retryAfterMs: number; snapshot: RateLimitSnapshot } {
    const bucket = this.getOrCreate(clientKey, nowMs);

    if (bucket.requestsUsed >= this.usageCap) {
      return {
        allowed: false,
        reason: "usage_cap",
        retryAfterMs: 0,
        snapshot: this.toSnapshot(bucket),
      };
    }

    if (bucket.tokens < cost) {
      const missing = cost - bucket.tokens;
      const retryAfterMs = Math.ceil((missing / this.refillPerSecond) * 1000);
      return {
        allowed: false,
        reason: "rate_limit",
        retryAfterMs,
        snapshot: this.toSnapshot(bucket),
      };
    }

    bucket.tokens -= cost;
    bucket.requestsUsed += 1;
    return {
      allowed: true,
      snapshot: this.toSnapshot(bucket),
    };
  }

  public resetKey(clientKey: string): void {
    this.buckets.delete(clientKey);
  }

  public getSnapshots(nowMs = Date.now()): RateLimitSnapshot[] {
    if (this.buckets.size === 0) {
      // Seed default key view without charging usage so the UI can show live limits before the first call.
      this.getOrCreate("demo-key", nowMs);
    }
    return Array.from(this.buckets.keys()).map((key) => this.toSnapshot(this.getOrCreate(key, nowMs)));
  }

  private toSnapshot(bucket: BucketRecord): RateLimitSnapshot {
    return {
      clientKey: bucket.clientKey,
      tokensRemaining: Number(bucket.tokens.toFixed(2)),
      capacity: this.capacity,
      refillPerSecond: this.refillPerSecond,
      requestsUsed: bucket.requestsUsed,
      usageCap: this.usageCap,
    };
  }
}
