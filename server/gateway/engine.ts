import crypto from "node:crypto";
import type {
  AttemptTrace,
  GatewayRequestInput,
  GatewayStatusResponse,
  GatewayTraceResult,
  ProviderConfig,
  RequestCapability,
} from "../../shared/types.ts";
import {
  DEFAULT_LIMITS_CONFIG,
  DEFAULT_RELIABILITY_CONFIG,
  IN_MEMORY_STATE_NOTICE,
  INITIAL_PROVIDERS,
} from "../config/providers.ts";
import { callLiveGeminiProvider } from "../providers/geminiAdapter.ts";
import { callSimulatedProvider, type SimulatedExecutionPlan } from "../providers/simulatedAdapter.ts";
import { CircuitBreakerRegistry } from "./circuitBreaker.ts";
import { calculateEstimatedCost, estimateTokensFromText } from "./cost.ts";
import { classifyUpstreamError, ProviderError } from "./errors.ts";
import { TokenBucketLimiter } from "./rateLimiter.ts";

/**
 * Simple deterministic PRNG (Mulberry32) used whenever a caller passes an
 * explicit seed so backoff jitter and simulated behavior can be reproduced.
 */
export function createSeededRng(seed?: number): () => number {
  if (typeof seed !== "number" || !Number.isFinite(seed)) {
    return () => Math.random();
  }
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ExecuteOptions {
  /** Optional fault plan resolver used by the fault injector / benchmark runner. */
  resolveSimulatedPlan?: (providerId: string, rng: () => number) => SimulatedExecutionPlan | undefined;
  /** Skip per-key rate limiting during isolated benchmark comparisons if needed. */
  bypassRateLimit?: boolean;
  /** Optional custom breaker registry for isolated ON/OFF benchmark runs. */
  breakersOverride?: CircuitBreakerRegistry;
  /** Optional custom RNG so benchmark runs stay deterministic across calls. */
  rngOverride?: () => number;
  /** Optional custom backoff scale so large simulated benchmarks finish briskly. */
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export class GatewayEngine {
  private readonly providers: ProviderConfig[];
  private readonly breakers: CircuitBreakerRegistry;
  private readonly rateLimiter: TokenBucketLimiter;
  private readonly requestLogs: GatewayTraceResult[] = [];
  private readonly serverStartedAt: string;

  constructor() {
    this.serverStartedAt = new Date().toISOString();
    this.providers = INITIAL_PROVIDERS.map((p) => ({
      ...p,
      capabilities: [...p.capabilities],
      pricing: { ...p.pricing },
    }));

    this.breakers = new CircuitBreakerRegistry({
      failureThreshold: DEFAULT_RELIABILITY_CONFIG.circuitFailureThreshold,
      cooldownMs: DEFAULT_RELIABILITY_CONFIG.circuitCooldownMs,
    });

    for (const provider of this.providers) {
      this.breakers.registerProvider(provider.id, provider.displayName, provider.kind === "simulated");
    }

    this.rateLimiter = new TokenBucketLimiter({
      capacity: DEFAULT_LIMITS_CONFIG.bucketCapacity,
      refillPerSecond: DEFAULT_LIMITS_CONFIG.refillTokensPerSecond,
      usageCap: DEFAULT_LIMITS_CONFIG.usageCapPerKey,
    });
  }

  public getProviders(): ProviderConfig[] {
    return this.providers.map((p) => ({
      ...p,
      capabilities: [...p.capabilities],
      pricing: { ...p.pricing },
    }));
  }

  public toggleProvider(providerId: string, enabled: boolean): ProviderConfig | null {
    const found = this.providers.find((p) => p.id === providerId);
    if (!found) return null;
    found.enabled = enabled;
    return { ...found, capabilities: [...found.capabilities], pricing: { ...found.pricing } };
  }

  public resetBreaker(providerId: string): boolean {
    return this.breakers.reset(providerId);
  }

  public resetAllBreakers(): void {
    this.breakers.resetAll();
  }

  public resetRateLimit(clientKey: string): void {
    this.rateLimiter.resetKey(clientKey);
  }

  public updatePricing(
    updates: Array<{ providerId: string; inputPer1MUsd: number; outputPer1MUsd: number }>,
  ): ProviderConfig[] {
    for (const item of updates) {
      const found = this.providers.find((p) => p.id === item.providerId);
      if (!found) continue;
      if (Number.isFinite(item.inputPer1MUsd) && item.inputPer1MUsd >= 0 && item.inputPer1MUsd <= 1000) {
        found.pricing.inputPer1MUsd = Number(item.inputPer1MUsd.toFixed(4));
      }
      if (Number.isFinite(item.outputPer1MUsd) && item.outputPer1MUsd >= 0 && item.outputPer1MUsd <= 1000) {
        found.pricing.outputPer1MUsd = Number(item.outputPer1MUsd.toFixed(4));
      }
    }
    return this.getProviders();
  }

  public getStatus(limitsMeta?: {
    maxSimulatedBenchmarkRequests: number;
    maxLiveBenchmarkRequests: number;
  }): GatewayStatusResponse {
    return {
      stateNotice: IN_MEMORY_STATE_NOTICE,
      serverStartedAt: this.serverStartedAt,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      limits: {
        maxSimulatedBenchmarkRequests: limitsMeta?.maxSimulatedBenchmarkRequests ?? 200,
        maxLiveBenchmarkRequests: limitsMeta?.maxLiveBenchmarkRequests ?? 5,
        maxPromptCharsStandard: DEFAULT_LIMITS_CONFIG.maxPromptCharsStandard,
        maxPromptCharsLongContext: DEFAULT_LIMITS_CONFIG.maxPromptCharsLongContext,
      },
      providers: this.getProviders(),
      breakers: this.breakers.getSnapshots(),
      rateLimits: this.rateLimiter.getSnapshots(),
      recentLogs: this.requestLogs.slice(0, 120),
    };
  }

  private appendLog(trace: GatewayTraceResult): void {
    this.requestLogs.unshift(trace);
    if (this.requestLogs.length > DEFAULT_LIMITS_CONFIG.maxLogEntries) {
      this.requestLogs.length = DEFAULT_LIMITS_CONFIG.maxLogEntries;
    }
  }

  public async execute(
    input: GatewayRequestInput,
    options: ExecuteOptions = {},
  ): Promise<{ httpStatus: number; result: GatewayTraceResult }> {
    const startedMs = Date.now();
    const requestId = `req_${crypto.randomBytes(5).toString("hex")}`;
    const clientKey = (input.clientKey?.trim() || "demo-key").slice(0, 48);
    const isSimulatedMode = input.mode === "simulated";
    const costLabel: "Live estimate" | "Simulated estimate" = isSimulatedMode
      ? "Simulated estimate"
      : "Live estimate";
    const prompt = input.prompt ?? "";
    const promptPreview = prompt.trim().slice(0, 100);
    const requirement: RequestCapability = input.requirement;
    const timeoutMs = clampNumber(
      input.timeoutMs ?? DEFAULT_RELIABILITY_CONFIG.timeoutMs,
      DEFAULT_RELIABILITY_CONFIG.minTimeoutMs,
      DEFAULT_RELIABILITY_CONFIG.maxTimeoutMs,
    );
    const maxRetries = clampNumber(
      input.maxRetries ?? DEFAULT_RELIABILITY_CONFIG.maxRetries,
      0,
      DEFAULT_RELIABILITY_CONFIG.maxAllowedRetries,
    );
    const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_RELIABILITY_CONFIG.baseBackoffMs;
    const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_RELIABILITY_CONFIG.maxBackoffMs;
    const rng = options.rngOverride ?? createSeededRng(input.seed);
    const breakers = options.breakersOverride ?? this.breakers;

    const attempts: AttemptTrace[] = [];

    const finalize = (params: {
      httpStatus: number;
      success: boolean;
      finalProvider?: ProviderConfig;
      answerText?: string;
      parsedJson?: unknown;
      errorCode?: GatewayTraceResult["errorCode"];
      errorMessage?: string;
      retryCount: number;
      retryOverheadMs: number;
      fallbackUsed: boolean;
      inputTokens?: number;
      outputTokens?: number;
    }): { httpStatus: number; result: GatewayTraceResult } => {
      const totalLatencyMs = Math.max(1, Date.now() - startedMs);
      const inputTokens = params.inputTokens ?? estimateTokensFromText(prompt);
      const outputTokens = params.outputTokens ?? 0;

      const costCalc = params.finalProvider
        ? calculateEstimatedCost({
            provider: params.finalProvider,
            inputTokens,
            outputTokens,
          })
        : { estimatedCostUsd: 0, costLabel };

      const providersTried = Array.from(
        new Set(
          attempts
            .filter((a) => a.status === "success" || a.status === "failed")
            .map((a) => a.providerLabel),
        ),
      );

      const trace: GatewayTraceResult = {
        requestId,
        timestamp: new Date(startedMs).toISOString(),
        mode: input.mode,
        isSimulated: isSimulatedMode,
        requirement,
        failoverEnabled: input.failoverEnabled,
        clientKey,
        promptPreview,
        promptChars: prompt.length,
        success: params.success,
        finalProviderId: params.finalProvider?.id ?? null,
        finalProviderLabel: params.finalProvider?.displayName ?? null,
        answerText: params.answerText ?? null,
        parsedJson: params.parsedJson ?? null,
        errorCode: params.errorCode ?? null,
        errorMessage: params.errorMessage ?? null,
        providersTried,
        retryCount: params.retryCount,
        retryOverheadMs: params.retryOverheadMs,
        fallbackUsed: params.fallbackUsed,
        totalLatencyMs,
        estimatedTokens: {
          input: inputTokens,
          output: outputTokens,
        },
        estimatedCostUsd: costCalc.estimatedCostUsd,
        costLabel: costCalc.costLabel,
        attempts,
      };

      this.appendLog(trace);
      return { httpStatus: params.httpStatus, result: trace };
    };

    // 1. Validate prompt presence and size limits.
    const maxChars =
      requirement === "long_context"
        ? DEFAULT_LIMITS_CONFIG.maxPromptCharsLongContext
        : DEFAULT_LIMITS_CONFIG.maxPromptCharsStandard;

    if (!prompt.trim()) {
      return finalize({
        httpStatus: 400,
        success: false,
        errorCode: "INVALID_REQUEST",
        errorMessage: "Prompt cannot be empty.",
        retryCount: 0,
        retryOverheadMs: 0,
        fallbackUsed: false,
      });
    }

    if (prompt.length > maxChars) {
      return finalize({
        httpStatus: 413,
        success: false,
        errorCode: "INVALID_REQUEST",
        errorMessage: `Prompt is ${prompt.length} characters, exceeding the ${maxChars} character limit for ${requirement}.`,
        retryCount: 0,
        retryOverheadMs: 0,
        fallbackUsed: false,
      });
    }

    // 2. Enforce per-key token bucket rate limit and cumulative usage cap.
    if (!options.bypassRateLimit) {
      const limitCheck = this.rateLimiter.consume(clientKey);
      if (!limitCheck.allowed) {
        const isCap = limitCheck.reason === "usage_cap";
        return finalize({
          httpStatus: 429,
          success: false,
          errorCode: isCap ? "USAGE_CAP_EXCEEDED" : "CLIENT_RATE_LIMITED",
          errorMessage: isCap
            ? `Client key "${clientKey}" reached its in-memory usage cap (${limitCheck.snapshot.usageCap} requests). Reset the limit or restart the server.`
            : `Client key "${clientKey}" exceeded the token-bucket rate limit. Retry in ~${Math.ceil(limitCheck.retryAfterMs / 1000)}s.`,
          retryCount: 0,
          retryOverheadMs: 0,
          fallbackUsed: false,
        });
      }
    }

    // 3. Build candidate provider pool and run capability checks.
    const modeProviders = this.providers.filter(
      (p) => p.enabled && p.kind === input.mode,
    );

    // Move preferred provider to front if specified and present in this mode.
    const orderedPool = [...modeProviders].sort((a, b) => {
      if (input.preferredProviderId) {
        if (a.id === input.preferredProviderId) return -1;
        if (b.id === input.preferredProviderId) return 1;
      }
      const roleRank = { primary: 0, fallback: 1, optional: 2 };
      return roleRank[a.role] - roleRank[b.role];
    });

    const eligibleProviders: ProviderConfig[] = [];
    for (const provider of orderedPool) {
      const supportsCapability = provider.capabilities.includes(requirement);
      const fitsContext = prompt.length <= provider.maxContextChars;
      if (supportsCapability && fitsContext) {
        eligibleProviders.push(provider);
      } else {
        const reason = !supportsCapability
          ? `${provider.displayName} does not support ${requirement}.`
          : `${provider.displayName} max context (${provider.maxContextChars} chars) is smaller than prompt (${prompt.length} chars).`;
        attempts.push({
          attemptNumber: attempts.length + 1,
          providerId: provider.id,
          providerLabel: provider.displayName,
          isSimulated: provider.kind === "simulated",
          status: "skipped_capability",
          startedAt: new Date().toISOString(),
          durationMs: 0,
          backoffBeforeMs: 0,
          errorCode: "CAPABILITY_UNSUPPORTED",
          errorMessage: reason,
          httpStatus: 422,
        });
      }
    }

    if (eligibleProviders.length === 0) {
      return finalize({
        httpStatus: 422,
        success: false,
        errorCode: "CAPABILITY_UNSUPPORTED",
        errorMessage: `No enabled ${input.mode} provider supports "${requirement}" for this prompt size (${prompt.length} chars). Enable a compatible provider or adjust the requirement.`,
        retryCount: 0,
        retryOverheadMs: 0,
        fallbackUsed: false,
      });
    }

    // When failover is OFF, only the primary eligible provider is tried (no fallback).
    const candidateChain = input.failoverEnabled
      ? eligibleProviders
      : [eligibleProviders[0]];

    let totalRetryCount = 0;
    let totalRetryOverheadMs = 0;
    let lastError: ProviderError | null = null;
    const primaryProviderId = candidateChain[0].id;

    // 4. Execute candidate chain with circuit breakers, bounded retries + backoff, and fallback.
    for (let providerIdx = 0; providerIdx < candidateChain.length; providerIdx += 1) {
      const provider = candidateChain[providerIdx];
      const fallbackUsed = provider.id !== primaryProviderId;

      const breakerCheck = breakers.canAttempt(provider.id);
      if (!breakerCheck.allowed) {
        attempts.push({
          attemptNumber: attempts.length + 1,
          providerId: provider.id,
          providerLabel: provider.displayName,
          isSimulated: provider.kind === "simulated",
          status: "skipped_circuit_open",
          startedAt: new Date().toISOString(),
          durationMs: 0,
          backoffBeforeMs: 0,
          errorCode: "CIRCUIT_OPEN",
          errorMessage: `${provider.displayName} circuit breaker is ${breakerCheck.state}; skipping to protect latency.`,
          httpStatus: 503,
        });
        lastError = new ProviderError({
          code: "CIRCUIT_OPEN",
          message: `${provider.displayName} circuit breaker is open.`,
          httpStatus: 503,
          retryable: true,
        });
        if (!input.failoverEnabled) {
          break;
        }
        continue;
      }

      // Bounded retries: when failover is OFF, do a single attempt (no retries) so OFF truly measures raw single-shot baseline.
      const allowedAttempts = input.failoverEnabled ? 1 + maxRetries : 1;
      let providerExhaustedWithRetryableError = false;

      for (let retryIdx = 0; retryIdx < allowedAttempts; retryIdx += 1) {
        let backoffBeforeMs = 0;
        if (retryIdx > 0) {
          totalRetryCount += 1;
          const expCap = Math.min(maxBackoffMs, baseBackoffMs * Math.pow(2, retryIdx - 1));
          // Full jitter spreads concurrent retries evenly across [0, expCap].
          backoffBeforeMs = Math.max(10, Math.floor(rng() * expCap));
          totalRetryOverheadMs += backoffBeforeMs;
          await sleep(backoffBeforeMs);
        }

        const attemptStartedMs = Date.now();
        try {
          const callOutput =
            provider.kind === "live"
              ? await callLiveGeminiProvider({
                  provider,
                  prompt,
                  requirement,
                  timeoutMs,
                })
              : await callSimulatedProvider({
                  provider,
                  prompt,
                  requirement,
                  timeoutMs,
                  rng,
                  plan: options.resolveSimulatedPlan?.(provider.id, rng),
                });

          // Verify JSON output contract strictly so malformed payloads trigger retry/fallback.
          let parsedJson: unknown = null;
          if (requirement === "json_output") {
            try {
              parsedJson = JSON.parse(callOutput.text);
            } catch {
              throw new ProviderError({
                code: "MALFORMED_RESPONSE",
                message: `${provider.displayName} returned malformed JSON output.`,
                httpStatus: 502,
                retryable: true,
              });
            }
          }

          const durationMs = Math.max(1, Date.now() - attemptStartedMs);
          breakers.recordSuccess(provider.id);

          attempts.push({
            attemptNumber: attempts.length + 1,
            providerId: provider.id,
            providerLabel: provider.displayName,
            isSimulated: provider.kind === "simulated",
            status: "success",
            startedAt: new Date(attemptStartedMs).toISOString(),
            durationMs,
            backoffBeforeMs,
            errorCode: null,
            errorMessage: null,
            httpStatus: 200,
          });

          return finalize({
            httpStatus: 200,
            success: true,
            finalProvider: provider,
            answerText: callOutput.text,
            parsedJson,
            retryCount: totalRetryCount,
            retryOverheadMs: totalRetryOverheadMs,
            fallbackUsed,
            inputTokens: callOutput.inputTokens,
            outputTokens: callOutput.outputTokens,
          });
        } catch (err) {
          const classified = classifyUpstreamError(err);
          lastError = classified;
          const durationMs = Math.max(1, Date.now() - attemptStartedMs);

          attempts.push({
            attemptNumber: attempts.length + 1,
            providerId: provider.id,
            providerLabel: provider.displayName,
            isSimulated: provider.kind === "simulated",
            status: "failed",
            startedAt: new Date(attemptStartedMs).toISOString(),
            durationMs,
            backoffBeforeMs,
            errorCode: classified.code,
            errorMessage: classified.message,
            httpStatus: classified.httpStatus,
          });

          if (!classified.retryable) {
            // Non-retryable client/auth errors fail immediately without hammering fallback.
            breakers.recordFailure(provider.id, classified.code);
            return finalize({
              httpStatus: classified.httpStatus,
              success: false,
              errorCode: classified.code,
              errorMessage: classified.message,
              retryCount: totalRetryCount,
              retryOverheadMs: totalRetryOverheadMs,
              fallbackUsed,
            });
          }

          providerExhaustedWithRetryableError = true;
        }
      }

      if (providerExhaustedWithRetryableError && lastError) {
        breakers.recordFailure(provider.id, lastError.code);
      }
    }

    return finalize({
      httpStatus: lastError?.httpStatus ?? 502,
      success: false,
      errorCode: lastError?.code ?? "PROVIDER_UNAVAILABLE",
      errorMessage:
        lastError?.message ??
        "All eligible providers failed to complete the request.",
      retryCount: totalRetryCount,
      retryOverheadMs: totalRetryOverheadMs,
      fallbackUsed: candidateChain.length > 1,
    });
  }
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}
