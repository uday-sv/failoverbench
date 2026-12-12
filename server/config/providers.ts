import type { ProviderConfig } from "../../shared/types.ts";

/**
 * Single editable provider and price table for FailoverBench.
 *
 * Why one file:
 * Model names, capabilities, and token price estimates change over time.
 * Keeping every real and simulated provider here makes updates predictable
 * without digging through routing or UI logic.
 *
 * Pricing notes:
 * - All dollar values are rough estimates in USD per 1M tokens for comparison.
 * - Gemini 4 Carbon is intentionally omitted because it is paid-only.
 * - Gemini 4 Neon is kept optional and disabled by default because it requires
 *   a paid Gemini API key.
 */
export const INITIAL_PROVIDERS: ProviderConfig[] = [
  {
    id: "gemini-4-hydrogen",
    displayName: "Gemini 4 Hydrogen",
    modelId: "gemini-4-hydrogen",
    kind: "live",
    role: "primary",
    enabled: true,
    paidOnly: false,
    note: "Primary live model. Supports plain text, JSON schema output, and long context with a free tier in AI Studio.",
    capabilities: ["plain_text", "json_output", "long_context"],
    maxContextChars: 1_000_000,
    pricing: {
      inputPer1MUsd: 1.5,
      outputPer1MUsd: 7.5,
      isEstimate: true,
      isSimulated: false,
    },
  },
  {
    id: "gemini-3.5-flash-lite",
    displayName: "Gemini 3.5 Flash-Lite",
    modelId: "gemini-3.5-flash-lite",
    kind: "live",
    role: "fallback",
    enabled: true,
    paidOnly: false,
    note: "Fast, low-cost live fallback model with a free tier in AI Studio.",
    capabilities: ["plain_text", "json_output", "long_context"],
    maxContextChars: 1_000_000,
    pricing: {
      inputPer1MUsd: 0.3,
      outputPer1MUsd: 2.5,
      isEstimate: true,
      isSimulated: false,
    },
  },
  {
    id: "gemini-4-neon",
    displayName: "Gemini 4 Neon (Optional · Paid Tier)",
    modelId: "gemini-4-neon",
    kind: "live",
    role: "optional",
    enabled: false,
    paidOnly: true,
    note: "Disabled by default because Gemini 4 Neon requires a paid API key. Enable only if you have billing configured.",
    capabilities: ["plain_text", "json_output", "long_context"],
    maxContextChars: 1_000_000,
    pricing: {
      inputPer1MUsd: 3.0,
      outputPer1MUsd: 15.0,
      isEstimate: true,
      isSimulated: false,
    },
  },
  {
    id: "sim-primary",
    displayName: "Sim Primary (Simulated)",
    modelId: "simulated-primary-v1",
    kind: "simulated",
    role: "primary",
    enabled: true,
    paidOnly: false,
    note: "Simulated primary model used to test failure injection safely without consuming Gemini API quota.",
    capabilities: ["plain_text", "json_output", "long_context"],
    maxContextChars: 500_000,
    pricing: {
      inputPer1MUsd: 1.5,
      outputPer1MUsd: 7.5,
      isEstimate: true,
      isSimulated: true,
    },
  },
  {
    id: "sim-fallback",
    displayName: "Sim Fallback (Simulated)",
    modelId: "simulated-fallback-v1",
    kind: "simulated",
    role: "fallback",
    enabled: true,
    paidOnly: false,
    note: "Simulated lower-cost fallback model supporting plain text, JSON output, and long context.",
    capabilities: ["plain_text", "json_output", "long_context"],
    maxContextChars: 500_000,
    pricing: {
      inputPer1MUsd: 0.3,
      outputPer1MUsd: 2.5,
      isEstimate: true,
      isSimulated: true,
    },
  },
  {
    id: "sim-text-only",
    displayName: "Sim Text-Only (Simulated)",
    modelId: "simulated-basic-text-v1",
    kind: "simulated",
    role: "optional",
    enabled: true,
    paidOnly: false,
    note: "Simulated lightweight provider supporting plain text only. Useful for verifying capability-aware fallback filtering.",
    capabilities: ["plain_text"],
    maxContextChars: 4_000,
    pricing: {
      inputPer1MUsd: 0.1,
      outputPer1MUsd: 0.4,
      isEstimate: true,
      isSimulated: true,
    },
  },
];

export const DEFAULT_RELIABILITY_CONFIG = {
  timeoutMs: 8_000,
  minTimeoutMs: 200,
  maxTimeoutMs: 30_000,
  maxRetries: 2,
  maxAllowedRetries: 4,
  baseBackoffMs: 120,
  maxBackoffMs: 1_500,
  circuitFailureThreshold: 3,
  circuitCooldownMs: 15_000,
};

export const DEFAULT_LIMITS_CONFIG = {
  bucketCapacity: 15,
  refillTokensPerSecond: 1.5,
  usageCapPerKey: 250,
  maxPromptCharsStandard: 16_000,
  maxPromptCharsLongContext: 50_000,
  maxLogEntries: 500,
};

export const IN_MEMORY_STATE_NOTICE =
  "All rate limits, usage caps, circuit breakers, and request logs live in server memory and reset whenever the server restarts.";
