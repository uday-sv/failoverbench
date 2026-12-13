import type {
  FaultInjectorState,
  FaultScenarioPreset,
  ProviderConfig,
  ProviderFaultProfile,
} from "../../shared/types.ts";
import type { SimulatedExecutionPlan } from "../providers/simulatedAdapter.ts";

/**
 * Named fault scenarios so users can reproduce classic LLM reliability failures
 * in one click without hand-tuning every probability slider.
 */
export const FAULT_SCENARIO_PRESETS: FaultScenarioPreset[] = [
  {
    id: "primary-outage",
    name: "Primary Outage (Simulated)",
    description:
      "Sim Primary suffers heavy HTTP 500s and timeouts while Sim Fallback stays healthy. Shows circuit breaking and fallback recovery.",
    recommendedTimeoutMs: 260,
    profiles: {
      "sim-primary": {
        baseLatencyMs: 32,
        jitterMs: 18,
        slowLatencyMs: 360,
        timeoutRate: 0.22,
        rateLimit429Rate: 0.08,
        serverError500Rate: 0.55,
        malformedRate: 0.0,
        slowRate: 0.05,
      },
      "sim-fallback": {
        baseLatencyMs: 26,
        jitterMs: 14,
        slowLatencyMs: 240,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.01,
        serverError500Rate: 0.02,
        malformedRate: 0.0,
        slowRate: 0.02,
      },
      "sim-text-only": {
        baseLatencyMs: 18,
        jitterMs: 10,
        slowLatencyMs: 180,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.0,
        serverError500Rate: 0.01,
        malformedRate: 0.0,
        slowRate: 0.0,
      },
    },
  },
  {
    id: "rate-limit-spike",
    name: "Rate-Limit Spike 429 (Simulated)",
    description:
      "Sim Primary rejects 60% of calls with HTTP 429. Shows exponential backoff retries absorbing transient throttling before falling back.",
    recommendedTimeoutMs: 400,
    profiles: {
      "sim-primary": {
        baseLatencyMs: 28,
        jitterMs: 16,
        slowLatencyMs: 320,
        timeoutRate: 0.02,
        rateLimit429Rate: 0.6,
        serverError500Rate: 0.05,
        malformedRate: 0.0,
        slowRate: 0.05,
      },
      "sim-fallback": {
        baseLatencyMs: 30,
        jitterMs: 15,
        slowLatencyMs: 260,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.05,
        serverError500Rate: 0.01,
        malformedRate: 0.0,
        slowRate: 0.02,
      },
      "sim-text-only": {
        baseLatencyMs: 20,
        jitterMs: 10,
        slowLatencyMs: 180,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.02,
        serverError500Rate: 0.0,
        malformedRate: 0.0,
        slowRate: 0.0,
      },
    },
  },
  {
    id: "tail-latency-storm",
    name: "Tail-Latency & Timeout Storm (Simulated)",
    description:
      "Sim Primary experiences severe slow responses that breach tight timeout budgets while Sim Fallback responds quickly.",
    recommendedTimeoutMs: 180,
    profiles: {
      "sim-primary": {
        baseLatencyMs: 40,
        jitterMs: 25,
        slowLatencyMs: 340,
        timeoutRate: 0.25,
        rateLimit429Rate: 0.05,
        serverError500Rate: 0.05,
        malformedRate: 0.0,
        slowRate: 0.45,
      },
      "sim-fallback": {
        baseLatencyMs: 24,
        jitterMs: 12,
        slowLatencyMs: 140,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.01,
        serverError500Rate: 0.01,
        malformedRate: 0.0,
        slowRate: 0.04,
      },
      "sim-text-only": {
        baseLatencyMs: 18,
        jitterMs: 8,
        slowLatencyMs: 120,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.0,
        serverError500Rate: 0.0,
        malformedRate: 0.0,
        slowRate: 0.02,
      },
    },
  },
  {
    id: "malformed-json",
    name: "Malformed JSON Degradation (Simulated)",
    description:
      "Sim Primary returns truncated/corrupt payloads on 55% of requests. Best tested with JSON Output so schema validation triggers failover.",
    recommendedTimeoutMs: 400,
    profiles: {
      "sim-primary": {
        baseLatencyMs: 30,
        jitterMs: 14,
        slowLatencyMs: 280,
        timeoutRate: 0.05,
        rateLimit429Rate: 0.05,
        serverError500Rate: 0.05,
        malformedRate: 0.55,
        slowRate: 0.0,
      },
      "sim-fallback": {
        baseLatencyMs: 28,
        jitterMs: 14,
        slowLatencyMs: 220,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.01,
        serverError500Rate: 0.01,
        malformedRate: 0.02,
        slowRate: 0.0,
      },
      "sim-text-only": {
        baseLatencyMs: 18,
        jitterMs: 8,
        slowLatencyMs: 160,
        timeoutRate: 0.0,
        rateLimit429Rate: 0.0,
        serverError500Rate: 0.0,
        malformedRate: 0.0,
        slowRate: 0.0,
      },
    },
  },
  {
    id: "healthy-baseline",
    name: "Healthy Baseline (Simulated)",
    description:
      "All simulated providers operate normally with zero injected faults. Confirms failover adds no unnecessary retries or latency overhead.",
    recommendedTimeoutMs: 500,
    profiles: {
      "sim-primary": {
        baseLatencyMs: 28,
        jitterMs: 12,
        slowLatencyMs: 220,
        timeoutRate: 0,
        rateLimit429Rate: 0,
        serverError500Rate: 0,
        malformedRate: 0,
        slowRate: 0,
      },
      "sim-fallback": {
        baseLatencyMs: 24,
        jitterMs: 10,
        slowLatencyMs: 200,
        timeoutRate: 0,
        rateLimit429Rate: 0,
        serverError500Rate: 0,
        malformedRate: 0,
        slowRate: 0,
      },
      "sim-text-only": {
        baseLatencyMs: 16,
        jitterMs: 8,
        slowLatencyMs: 150,
        timeoutRate: 0,
        rateLimit429Rate: 0,
        serverError500Rate: 0,
        malformedRate: 0,
        slowRate: 0,
      },
    },
  },
];

function clampRate(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, Number(n.toFixed(3))));
}

function clampMs(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Stateful in-memory fault injector for simulated providers.
 * Uses an external seeded RNG when resolving plans so benchmark runs with
 * identical seeds encounter identical injected failures.
 */
export class FaultInjector {
  private readonly profiles = new Map<string, ProviderFaultProfile>();
  private activeScenarioId = "primary-outage";
  private defaultSeed: number | null = 42;

  constructor(providers: ProviderConfig[]) {
    for (const provider of providers) {
      if (provider.kind !== "simulated") continue;
      this.profiles.set(provider.id, {
        providerId: provider.id,
        providerLabel: provider.displayName,
        baseLatencyMs: 30,
        jitterMs: 15,
        slowLatencyMs: 320,
        timeoutRate: 0,
        rateLimit429Rate: 0,
        serverError500Rate: 0,
        malformedRate: 0,
        slowRate: 0,
      });
    }
    this.applyPreset("primary-outage");
  }

  public getState(): FaultInjectorState {
    return {
      activeScenarioId: this.activeScenarioId,
      defaultSeed: this.defaultSeed,
      profiles: Array.from(this.profiles.values()).map((p) => ({ ...p })),
      presets: FAULT_SCENARIO_PRESETS,
    };
  }

  public getProfilesForScenario(scenarioId: string): {
    scenarioName: string;
    recommendedTimeoutMs: number;
    profiles: Map<string, ProviderFaultProfile>;
  } {
    if (scenarioId === "custom") {
      const cloned = new Map<string, ProviderFaultProfile>();
      for (const [id, profile] of this.profiles.entries()) {
        cloned.set(id, { ...profile });
      }
      return {
        scenarioName: "Custom Fault Config (Simulated)",
        recommendedTimeoutMs: 350,
        profiles: cloned,
      };
    }

    const preset = FAULT_SCENARIO_PRESETS.find((p) => p.id === scenarioId);
    if (!preset) {
      return this.getProfilesForScenario("custom");
    }

    const mapped = new Map<string, ProviderFaultProfile>();
    for (const [id, current] of this.profiles.entries()) {
      const presetValues = preset.profiles[id];
      mapped.set(id, {
        ...current,
        ...(presetValues ?? {}),
      });
    }

    return {
      scenarioName: preset.name,
      recommendedTimeoutMs: preset.recommendedTimeoutMs,
      profiles: mapped,
    };
  }

  public applyPreset(presetId: string): FaultScenarioPreset | null {
    const preset = FAULT_SCENARIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return null;

    for (const [id, current] of this.profiles.entries()) {
      const next = preset.profiles[id];
      if (next) {
        this.profiles.set(id, {
          ...current,
          ...next,
        });
      }
    }
    this.activeScenarioId = preset.id;
    return preset;
  }

  public updateConfig(input: {
    defaultSeed?: number | null;
    profiles?: Array<Partial<ProviderFaultProfile> & { providerId: string }>;
  }): FaultInjectorState {
    if (input.defaultSeed === null) {
      this.defaultSeed = null;
    } else if (typeof input.defaultSeed === "number" && Number.isFinite(input.defaultSeed)) {
      this.defaultSeed = Math.floor(Math.abs(input.defaultSeed)) % 1_000_000_000;
    }

    if (Array.isArray(input.profiles)) {
      for (const update of input.profiles) {
        const existing = this.profiles.get(update.providerId);
        if (!existing) continue;

        const timeoutRate = clampRate(update.timeoutRate, existing.timeoutRate);
        const rateLimit429Rate = clampRate(update.rateLimit429Rate, existing.rateLimit429Rate);
        const serverError500Rate = clampRate(update.serverError500Rate, existing.serverError500Rate);
        const malformedRate = clampRate(update.malformedRate, existing.malformedRate);
        const slowRate = clampRate(update.slowRate, existing.slowRate);

        // Normalize hard-fault probabilities proportionally only if their sum exceeds 1.0.
        const faultSum = timeoutRate + rateLimit429Rate + serverError500Rate + malformedRate;
        const scale = faultSum > 1 ? 1 / faultSum : 1;

        this.profiles.set(update.providerId, {
          ...existing,
          baseLatencyMs: clampMs(update.baseLatencyMs, 5, 2000, existing.baseLatencyMs),
          jitterMs: clampMs(update.jitterMs, 0, 1000, existing.jitterMs),
          slowLatencyMs: clampMs(update.slowLatencyMs, 50, 5000, existing.slowLatencyMs),
          timeoutRate: Number((timeoutRate * scale).toFixed(3)),
          rateLimit429Rate: Number((rateLimit429Rate * scale).toFixed(3)),
          serverError500Rate: Number((serverError500Rate * scale).toFixed(3)),
          malformedRate: Number((malformedRate * scale).toFixed(3)),
          slowRate,
        });
      }
      this.activeScenarioId = "custom";
    }

    return this.getState();
  }

  public resolvePlan(
    providerId: string,
    rng: () => number,
    profilesOverride?: Map<string, ProviderFaultProfile>,
  ): SimulatedExecutionPlan | undefined {
    const profile = (profilesOverride ?? this.profiles).get(providerId);
    if (!profile) return undefined;

    const faultRoll = rng();
    const slowRoll = rng();
    const jitterRoll = rng();

    let latencyMs = profile.baseLatencyMs + Math.floor(jitterRoll * (profile.jitterMs + 1));
    if (slowRoll < profile.slowRate) {
      latencyMs = profile.slowLatencyMs + Math.floor(jitterRoll * 40);
    }

    let cursor = profile.timeoutRate;
    if (faultRoll < cursor) {
      return { latencyMs: Math.max(latencyMs, profile.slowLatencyMs), fault: "timeout" };
    }

    cursor += profile.rateLimit429Rate;
    if (faultRoll < cursor) {
      return { latencyMs, fault: "rate_limit_429" };
    }

    cursor += profile.serverError500Rate;
    if (faultRoll < cursor) {
      return { latencyMs, fault: "server_error_500" };
    }

    cursor += profile.malformedRate;
    if (faultRoll < cursor) {
      return { latencyMs, fault: "malformed_response" };
    }

    return { latencyMs };
  }
}
