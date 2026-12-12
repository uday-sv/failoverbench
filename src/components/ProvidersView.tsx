import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type {
  CircuitBreakerSnapshot,
  GatewayStatusResponse,
  ProviderConfig,
  RateLimitSnapshot,
} from "../../shared/types.ts";
import {
  resetClientLimits,
  resetProviderBreaker,
  toggleProviderEnabled,
} from "../api/client.ts";

interface ProvidersViewProps {
  providers: ProviderConfig[];
  breakers: CircuitBreakerSnapshot[];
  rateLimits: RateLimitSnapshot[];
  onStatusUpdated: (next: GatewayStatusResponse) => void;
}

function breakerTone(state: CircuitBreakerSnapshot["state"]): string {
  if (state === "closed") return "text-emerald-700 dark:text-emerald-400";
  if (state === "half_open") return "text-amber-700 dark:text-amber-400";
  return "text-red-700 dark:text-red-400";
}

function breakerLabel(state: CircuitBreakerSnapshot["state"]): string {
  if (state === "closed") return "Closed (Healthy)";
  if (state === "half_open") return "Half-Open (Probe Ready)";
  return "Open (Short-Circuited)";
}

export function ProvidersView({
  providers,
  breakers,
  rateLimits,
  onStatusUpdated,
}: ProvidersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const breakerById = new Map(breakers.map((b) => [b.providerId, b]));

  const handleToggle = async (provider: ProviderConfig) => {
    setBusyId(provider.id);
    setErrorMsg(null);
    try {
      const next = await toggleProviderEnabled(provider.id, !provider.enabled);
      onStatusUpdated(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not toggle provider.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResetBreaker = async (providerId: string) => {
    setBusyId(`reset-${providerId}`);
    setErrorMsg(null);
    try {
      const next = await resetProviderBreaker(providerId);
      onStatusUpdated(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not reset circuit breaker.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResetLimit = async (clientKey: string) => {
    setBusyId(`limit-${clientKey}`);
    setErrorMsg(null);
    try {
      const next = await resetClientLimits(clientKey);
      onStatusUpdated(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not reset rate limit.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Providers, Circuit Breakers & Limits
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Toggle providers on or off to test capability checks and fallback paths, inspect circuit breaker state, and monitor in-memory token buckets.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Configured Providers & Circuit Breakers
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Pricing figures are editable estimates (USD per 1M tokens) for comparison only. Simulated providers are labelled explicitly.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-6 py-3">Provider</th>
                <th className="px-4 py-3">Capabilities</th>
                <th className="px-4 py-3">Est. Price (In / Out per 1M)</th>
                <th className="px-4 py-3">Circuit Breaker</th>
                <th className="px-6 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {providers.map((provider) => {
                const breaker = breakerById.get(provider.id);
                return (
                  <tr
                    key={provider.id}
                    className="align-top transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-6 py-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {provider.displayName}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{provider.modelId}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span
                          className={
                            provider.kind === "simulated"
                              ? "font-medium text-amber-700 dark:text-amber-400"
                              : "font-medium text-blue-700 dark:text-blue-400"
                          }
                        >
                          {provider.kind === "simulated" ? "Simulated" : "Live Gemini"}
                        </span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{provider.role}</span>
                      </p>
                      <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                        {provider.note}
                      </p>
                    </td>

                    <td className="px-4 py-4 text-xs text-slate-700 dark:text-slate-300">
                      <p>{provider.capabilities.map((c) => c.replace("_", " ")).join(" · ")}</p>
                      <p className="mt-1 font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        Max {provider.maxContextChars.toLocaleString()} chars
                      </p>
                    </td>

                    <td className="px-4 py-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      <p>
                        ${provider.pricing.inputPer1MUsd.toFixed(2)} / $
                        {provider.pricing.outputPer1MUsd.toFixed(2)}
                      </p>
                      <p className="mt-1 font-sans text-slate-500 dark:text-slate-400">
                        {provider.kind === "simulated" ? "Simulated estimate" : "Live estimate"}
                      </p>
                    </td>

                    <td className="px-4 py-4 text-xs">
                      {breaker ? (
                        <div>
                          <p className={`font-medium ${breakerTone(breaker.state)}`}>
                            {breakerLabel(breaker.state)}
                          </p>
                          <p className="mt-1 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            Failures: {breaker.consecutiveFailures}/{breaker.failureThreshold}
                            {breaker.cooldownRemainingMs > 0
                              ? ` · Cooldown ${Math.ceil(breaker.cooldownRemainingMs / 1000)}s`
                              : ""}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400">Unregistered</span>
                      )}
                    </td>

                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === provider.id}
                          onClick={() => handleToggle(provider)}
                          className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            provider.enabled
                              ? "border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                              : "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
                          }`}
                        >
                          {provider.enabled ? "Disable" : "Enable"}
                        </button>

                        {breaker && (breaker.state !== "closed" || breaker.consecutiveFailures > 0) && (
                          <button
                            type="button"
                            disabled={busyId === `reset-${provider.id}`}
                            onClick={() => handleResetBreaker(provider.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Per-Key Token Buckets & Usage Caps (In Memory)
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Each client key has a refilling token bucket for burst smoothing plus a cumulative usage cap. All counters reset on server restart.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-6 py-3">Client Key</th>
                <th className="px-4 py-3 text-right">Tokens Available</th>
                <th className="px-4 py-3 text-right">Refill Rate</th>
                <th className="px-4 py-3 text-right">Usage Cap</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rateLimits.map((bucket) => (
                <tr key={bucket.clientKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-3 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                    {bucket.clientKey}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {bucket.tokensRemaining.toFixed(1)} / {bucket.capacity}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {bucket.refillPerSecond} tok/s
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {bucket.requestsUsed} / {bucket.usageCap}
                  </td>
                  <td className="px-6 py-3 text-right">
                    <button
                      type="button"
                      disabled={busyId === `limit-${bucket.clientKey}`}
                      onClick={() => handleResetLimit(bucket.clientKey)}
                      className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Reset Key
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
