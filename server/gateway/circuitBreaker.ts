import type { CircuitBreakerSnapshot, CircuitState } from "../../shared/types.ts";

interface BreakerRecord {
  providerId: string;
  providerLabel: string;
  isSimulated: boolean;
  state: CircuitState;
  consecutiveFailures: number;
  openedAtMs: number | null;
  lastFailureReason: string | null;
  lastTransitionAtMs: number;
  halfOpenProbeInFlight: boolean;
}

/**
 * Per-provider circuit breaker stored in memory.
 *
 * Why a circuit breaker matters:
 * When a provider is down, retrying every incoming request wastes latency and
 * hammers a struggling upstream. Opening the circuit lets the gateway fail fast
 * directly to a healthy fallback, then test recovery with a single half-open
 * probe after the cooldown window expires.
 */
export class CircuitBreakerRegistry {
  private readonly records = new Map<string, BreakerRecord>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(options: { failureThreshold: number; cooldownMs: number }) {
    this.failureThreshold = options.failureThreshold;
    this.cooldownMs = options.cooldownMs;
  }

  public registerProvider(providerId: string, providerLabel: string, isSimulated: boolean): void {
    if (!this.records.has(providerId)) {
      this.records.set(providerId, {
        providerId,
        providerLabel,
        isSimulated,
        state: "closed",
        consecutiveFailures: 0,
        openedAtMs: null,
        lastFailureReason: null,
        lastTransitionAtMs: Date.now(),
        halfOpenProbeInFlight: false,
      });
    }
  }

  /**
   * Checks whether a request is allowed to attempt this provider right now.
   * Transitions an open breaker to half_open once cooldownMs has elapsed.
   */
  public canAttempt(providerId: string, nowMs = Date.now()): { allowed: boolean; state: CircuitState } {
    const rec = this.records.get(providerId);
    if (!rec) {
      return { allowed: true, state: "closed" };
    }

    if (rec.state === "closed") {
      return { allowed: true, state: "closed" };
    }

    if (rec.state === "open") {
      const elapsed = rec.openedAtMs ? nowMs - rec.openedAtMs : this.cooldownMs;
      if (elapsed >= this.cooldownMs) {
        rec.state = "half_open";
        rec.halfOpenProbeInFlight = true;
        rec.lastTransitionAtMs = nowMs;
        return { allowed: true, state: "half_open" };
      }
      return { allowed: false, state: "open" };
    }

    // Half-open allows only one concurrent probe so we do not flood recovery.
    if (rec.halfOpenProbeInFlight) {
      return { allowed: false, state: "half_open" };
    }
    rec.halfOpenProbeInFlight = true;
    return { allowed: true, state: "half_open" };
  }

  public recordSuccess(providerId: string, nowMs = Date.now()): void {
    const rec = this.records.get(providerId);
    if (!rec) return;

    const changed = rec.state !== "closed";
    rec.state = "closed";
    rec.consecutiveFailures = 0;
    rec.openedAtMs = null;
    rec.halfOpenProbeInFlight = false;
    if (changed) {
      rec.lastTransitionAtMs = nowMs;
    }
  }

  public recordFailure(providerId: string, reason: string, nowMs = Date.now()): void {
    const rec = this.records.get(providerId);
    if (!rec) return;

    rec.consecutiveFailures += 1;
    rec.lastFailureReason = reason;
    rec.halfOpenProbeInFlight = false;

    if (rec.state === "half_open" || rec.consecutiveFailures >= this.failureThreshold) {
      rec.state = "open";
      rec.openedAtMs = nowMs;
      rec.lastTransitionAtMs = nowMs;
    }
  }

  public reset(providerId: string, nowMs = Date.now()): boolean {
    const rec = this.records.get(providerId);
    if (!rec) return false;

    rec.state = "closed";
    rec.consecutiveFailures = 0;
    rec.openedAtMs = null;
    rec.lastFailureReason = null;
    rec.halfOpenProbeInFlight = false;
    rec.lastTransitionAtMs = nowMs;
    return true;
  }

  public resetAll(nowMs = Date.now()): void {
    for (const id of this.records.keys()) {
      this.reset(id, nowMs);
    }
  }

  public getSnapshots(nowMs = Date.now()): CircuitBreakerSnapshot[] {
    return Array.from(this.records.values()).map((rec) => {
      let state = rec.state;
      let cooldownRemainingMs = 0;

      if (rec.state === "open" && rec.openedAtMs !== null) {
        const remaining = this.cooldownMs - (nowMs - rec.openedAtMs);
        if (remaining > 0) {
          cooldownRemainingMs = remaining;
        } else {
          // Display half_open readiness once cooldown has elapsed.
          state = "half_open";
          cooldownRemainingMs = 0;
        }
      }

      return {
        providerId: rec.providerId,
        providerLabel: rec.providerLabel,
        isSimulated: rec.isSimulated,
        state,
        consecutiveFailures: rec.consecutiveFailures,
        failureThreshold: this.failureThreshold,
        cooldownMs: this.cooldownMs,
        openedAt: rec.openedAtMs ? new Date(rec.openedAtMs).toISOString() : null,
        cooldownRemainingMs,
        lastFailureReason: rec.lastFailureReason,
        lastTransitionAt: new Date(rec.lastTransitionAtMs).toISOString(),
      };
    });
  }
}
