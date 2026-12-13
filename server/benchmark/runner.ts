import crypto from "node:crypto";
import type {
  BenchmarkCapabilityMode,
  BenchmarkPassMetrics,
  BenchmarkRunRequest,
  BenchmarkRunResult,
  GatewayTraceResult,
  LiveBenchmarkRequest,
  RequestCapability,
} from "../../shared/types.ts";
import { DEFAULT_RELIABILITY_CONFIG } from "../config/providers.ts";
import type { FaultInjector } from "../faults/injector.ts";
import { CircuitBreakerRegistry } from "../gateway/circuitBreaker.ts";
import { createSeededRng, type GatewayEngine } from "../gateway/engine.ts";

export const BENCHMARK_HARD_CAPS = {
  maxSimulatedRequests: 200,
  maxLiveRequests: 5,
  maxStoredRuns: 25,
};

const BENCHMARK_PROMPTS: Record<RequestCapability, string[]> = {
  plain_text: [
    "Summarize why circuit breakers reduce tail latency during upstream outages.",
    "Explain how full jitter improves exponential backoff under concurrent retries.",
    "Contrast transient 429 errors against non-retryable 400 validation errors.",
    "Explain why capability checks must happen before routing to a fallback model.",
  ],
  json_output: [
    "Return a JSON summary listing two trade-offs of aggressive retry timeouts.",
    "Return structured JSON describing the closed, open, and half-open breaker states.",
    "Return structured JSON explaining how token buckets absorb burst traffic.",
  ],
  long_context: [
    "Analyze this incident timeline and identify the primary bottleneck: " +
      "12:00 UTC primary upstream reported elevated 500 error rate; 12:01 UTC retry queue grew; 12:02 UTC circuit breaker opened and traffic shifted to fallback cleanly. ".repeat(
        8,
      ),
  ],
};

function computePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.ceil((percentile / 100) * sortedValues.length) - 1;
  return sortedValues[Math.min(sortedValues.length - 1, Math.max(0, idx))];
}

function summarizePass(params: {
  failoverEnabled: boolean;
  traces: GatewayTraceResult[];
  breakers: CircuitBreakerRegistry;
  isSimulated: boolean;
}): BenchmarkPassMetrics {
  const { failoverEnabled, traces, breakers, isSimulated } = params;
  const totalRequests = traces.length;
  const successCount = traces.filter((t) => t.success).length;
  const failureCount = totalRequests - successCount;
  const fallbackCount = traces.filter((t) => t.fallbackUsed && t.success).length;
  const totalRetries = traces.reduce((acc, t) => acc + t.retryCount, 0);
  const totalRetryOverheadMs = traces.reduce((acc, t) => acc + t.retryOverheadMs, 0);
  const totalEstimatedCostUsd = Number(
    traces.reduce((acc, t) => acc + t.estimatedCostUsd, 0).toFixed(6),
  );

  const latencies = traces.map((t) => t.totalLatencyMs).sort((a, b) => a - b);
  const sumLatency = latencies.reduce((acc, v) => acc + v, 0);

  const errorBreakdown: Record<string, number> = {};
  let circuitBreakerTrips = 0;

  for (const trace of traces) {
    if (!trace.success && trace.errorCode) {
      errorBreakdown[trace.errorCode] = (errorBreakdown[trace.errorCode] ?? 0) + 1;
    }
    for (const attempt of trace.attempts) {
      if (attempt.status === "skipped_circuit_open") {
        circuitBreakerTrips += 1;
      }
    }
  }

  return {
    failoverEnabled,
    totalRequests,
    successCount,
    failureCount,
    successRatePct: totalRequests > 0 ? Number(((successCount / totalRequests) * 100).toFixed(1)) : 0,
    p50LatencyMs: computePercentile(latencies, 50),
    p95LatencyMs: computePercentile(latencies, 95),
    avgLatencyMs: totalRequests > 0 ? Math.round(sumLatency / totalRequests) : 0,
    fallbackCount,
    fallbackRatePct:
      totalRequests > 0 ? Number(((fallbackCount / totalRequests) * 100).toFixed(1)) : 0,
    totalRetries,
    avgRetriesPerRequest:
      totalRequests > 0 ? Number((totalRetries / totalRequests).toFixed(2)) : 0,
    totalRetryOverheadMs,
    avgRetryOverheadMs: totalRequests > 0 ? Math.round(totalRetryOverheadMs / totalRequests) : 0,
    circuitBreakerTrips,
    totalEstimatedCostUsd,
    avgEstimatedCostUsd:
      totalRequests > 0 ? Number((totalEstimatedCostUsd / totalRequests).toFixed(6)) : 0,
    costLabel: isSimulated ? "Simulated estimate" : "Live estimate",
    errorBreakdown,
    finalBreakers: breakers.getSnapshots(),
  };
}

function pickCapability(mode: BenchmarkCapabilityMode, idx: number): RequestCapability {
  if (mode !== "mixed") return mode;
  const cycle: RequestCapability[] = ["plain_text", "json_output", "plain_text", "long_context"];
  return cycle[idx % cycle.length];
}

function pickPrompt(capability: RequestCapability, idx: number): string {
  const pool = BENCHMARK_PROMPTS[capability];
  return pool[idx % pool.length];
}

/**
 * Executes repeatable simulated ON vs OFF benchmarks and hard-capped live
 * Gemini verification runs, keeping run history in server memory.
 */
export class BenchmarkRunner {
  private readonly runs: BenchmarkRunResult[] = [];
  private readonly gateway: GatewayEngine;
  private readonly faultInjector: FaultInjector;

  constructor(gateway: GatewayEngine, faultInjector: FaultInjector) {
    this.gateway = gateway;
    this.faultInjector = faultInjector;
  }

  public listRuns(): BenchmarkRunResult[] {
    return this.runs;
  }

  public getRun(runId: string): BenchmarkRunResult | null {
    return this.runs.find((r) => r.runId === runId) ?? null;
  }

  private saveRun(run: BenchmarkRunResult): void {
    this.runs.unshift(run);
    if (this.runs.length > BENCHMARK_HARD_CAPS.maxStoredRuns) {
      this.runs.length = BENCHMARK_HARD_CAPS.maxStoredRuns;
    }
  }

  private createIsolatedBreakers(cooldownMs: number): CircuitBreakerRegistry {
    const registry = new CircuitBreakerRegistry({
      failureThreshold: DEFAULT_RELIABILITY_CONFIG.circuitFailureThreshold,
      cooldownMs,
    });
    for (const provider of this.gateway.getProviders()) {
      registry.registerProvider(
        provider.id,
        provider.displayName,
        provider.kind === "simulated",
      );
    }
    return registry;
  }

  /**
   * Runs N requests with failover OFF and N identical seeded requests with
   * failover ON against simulated providers so Gemini quota is never consumed.
   */
  public async runSimulatedComparison(
    input: BenchmarkRunRequest,
  ): Promise<BenchmarkRunResult> {
    const startedMs = Date.now();
    const requestCount = Math.round(input.requestCount);
    if (!Number.isFinite(requestCount) || requestCount < 1 || requestCount > BENCHMARK_HARD_CAPS.maxSimulatedRequests) {
      throw new Error(
        `Simulated benchmark requestCount must be between 1 and ${BENCHMARK_HARD_CAPS.maxSimulatedRequests}.`,
      );
    }

    const scenarioData = this.faultInjector.getProfilesForScenario(input.scenarioId);
    const seed =
      typeof input.seed === "number" && Number.isFinite(input.seed)
        ? Math.floor(Math.abs(input.seed)) % 1_000_000_000
        : Math.floor(Math.random() * 1_000_000);
    const timeoutMs =
      typeof input.timeoutMs === "number" && Number.isFinite(input.timeoutMs)
        ? Math.min(10_000, Math.max(100, Math.round(input.timeoutMs)))
        : scenarioData.recommendedTimeoutMs;
    const maxRetries =
      typeof input.maxRetries === "number" && Number.isFinite(input.maxRetries)
        ? Math.min(4, Math.max(0, Math.round(input.maxRetries)))
        : DEFAULT_RELIABILITY_CONFIG.maxRetries;

    // Run both passes with identical per-request seeds so ON and OFF face the exact same primary fault sequence.
    const executePass = async (failoverEnabled: boolean) => {
      // Shorter breaker cooldown during simulated benchmarks lets half-open recovery happen within a single run.
      const isolatedBreakers = this.createIsolatedBreakers(600);
      const traces: GatewayTraceResult[] = [];
      const concurrency = 4;

      for (let batchStart = 0; batchStart < requestCount; batchStart += concurrency) {
        const batchPromises: Array<Promise<GatewayTraceResult>> = [];
        const batchEnd = Math.min(requestCount, batchStart + concurrency);

        for (let idx = batchStart; idx < batchEnd; idx += 1) {
          const capability = pickCapability(input.requirement, idx);
          const prompt = pickPrompt(capability, idx);
          const perRequestRng = createSeededRng(seed + idx * 7919);

          batchPromises.push(
            this.gateway
              .execute(
                {
                  prompt,
                  requirement: capability,
                  mode: "simulated",
                  failoverEnabled,
                  clientKey: failoverEnabled ? "bench-on" : "bench-off",
                  timeoutMs,
                  maxRetries,
                  seed: seed + idx * 7919,
                },
                {
                  bypassRateLimit: true,
                  breakersOverride: isolatedBreakers,
                  rngOverride: perRequestRng,
                  baseBackoffMs: 25,
                  maxBackoffMs: 140,
                  resolveSimulatedPlan: (providerId, rng) =>
                    this.faultInjector.resolvePlan(providerId, rng, scenarioData.profiles),
                },
              )
              .then((res) => res.result),
          );
        }

        const batchResults = await Promise.all(batchPromises);
        traces.push(...batchResults);
      }

      return {
        traces,
        metrics: summarizePass({
          failoverEnabled,
          traces,
          breakers: isolatedBreakers,
          isSimulated: true,
        }),
      };
    };

    const offPass = await executePass(false);
    const onPass = await executePass(true);

    const run: BenchmarkRunResult = {
      runId: `bench_${crypto.randomBytes(4).toString("hex")}`,
      createdAt: new Date(startedMs).toISOString(),
      kind: "simulated_comparison",
      isSimulated: true,
      scenarioId: input.scenarioId,
      scenarioName: scenarioData.scenarioName,
      seed,
      requestCount,
      requirement: input.requirement,
      timeoutMs,
      maxRetries,
      durationMs: Math.max(1, Date.now() - startedMs),
      faultProfilesSnapshot: Array.from(scenarioData.profiles.values()).map((p) => ({ ...p })),
      failoverOff: offPass.metrics,
      failoverOn: onPass.metrics,
      sampleTraces: [...onPass.traces.slice(0, 8), ...offPass.traces.slice(0, 8)],
    };

    this.saveRun(run);
    return run;
  }

  /**
   * Small, strictly capped live test against real Gemini models
   * (gemini-4-hydrogen primary, gemini-3.5-flash-lite fallback).
   */
  public async runLiveGeminiTest(
    input: LiveBenchmarkRequest,
  ): Promise<BenchmarkRunResult> {
    const startedMs = Date.now();
    const requestCount = Math.round(input.requestCount);
    if (!Number.isFinite(requestCount) || requestCount < 1 || requestCount > BENCHMARK_HARD_CAPS.maxLiveRequests) {
      throw new Error(
        `Live Gemini test is hard-capped between 1 and ${BENCHMARK_HARD_CAPS.maxLiveRequests} requests to protect API quota.`,
      );
    }

    const timeoutMs =
      typeof input.timeoutMs === "number" && Number.isFinite(input.timeoutMs)
        ? Math.min(30_000, Math.max(1_000, Math.round(input.timeoutMs)))
        : 10_000;
    const maxRetries =
      typeof input.maxRetries === "number" && Number.isFinite(input.maxRetries)
        ? Math.min(2, Math.max(0, Math.round(input.maxRetries)))
        : 1;

    const isolatedBreakers = this.createIsolatedBreakers(15_000);
    const traces: GatewayTraceResult[] = [];

    for (let idx = 0; idx < requestCount; idx += 1) {
      const prompt = pickPrompt(input.requirement, idx);
      const { result } = await this.gateway.execute(
        {
          prompt,
          requirement: input.requirement,
          mode: "live",
          failoverEnabled: input.failoverEnabled,
          clientKey: "live-test",
          timeoutMs,
          maxRetries,
        },
        {
          breakersOverride: isolatedBreakers,
        },
      );
      traces.push(result);
    }

    const metrics = summarizePass({
      failoverEnabled: input.failoverEnabled,
      traces,
      breakers: isolatedBreakers,
      isSimulated: false,
    });

    const run: BenchmarkRunResult = {
      runId: `live_${crypto.randomBytes(4).toString("hex")}`,
      createdAt: new Date(startedMs).toISOString(),
      kind: "live_test",
      isSimulated: false,
      scenarioId: "live-gemini",
      scenarioName: "Live Gemini Test (Capped)",
      seed: null,
      requestCount,
      requirement: input.requirement,
      timeoutMs,
      maxRetries,
      durationMs: Math.max(1, Date.now() - startedMs),
      faultProfilesSnapshot: [],
      failoverOff: input.failoverEnabled ? null : metrics,
      failoverOn: input.failoverEnabled ? metrics : null,
      sampleTraces: traces,
    };

    this.saveRun(run);
    return run;
  }
}
