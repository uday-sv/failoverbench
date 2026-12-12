import type { ProviderConfig } from "../../shared/types.ts";

/**
 * Rough token estimation fallback (~4 characters per token for English text).
 * Used for simulated providers and whenever a provider omits token metadata.
 */
export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Calculates an estimated USD cost from the editable provider price table.
 * Always marked as an estimate so reports never confuse it with actual billing.
 */
export function calculateEstimatedCost(params: {
  provider: ProviderConfig;
  inputTokens: number;
  outputTokens: number;
}): {
  estimatedCostUsd: number;
  costLabel: "Live estimate" | "Simulated estimate";
} {
  const { provider, inputTokens, outputTokens } = params;
  const inputUsd = (inputTokens / 1_000_000) * provider.pricing.inputPer1MUsd;
  const outputUsd = (outputTokens / 1_000_000) * provider.pricing.outputPer1MUsd;
  const total = Number((inputUsd + outputUsd).toFixed(6));

  return {
    estimatedCostUsd: total,
    costLabel: provider.kind === "simulated" ? "Simulated estimate" : "Live estimate",
  };
}
