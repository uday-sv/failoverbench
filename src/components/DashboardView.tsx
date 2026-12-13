import { useState } from "react";
import { Check, Copy, Download, Play, RotateCcw } from "lucide-react";
import type {
  BenchmarkRunResult,
  CircuitBreakerSnapshot,
  GatewayStatusResponse,
  GatewayTraceResult,
} from "../../shared/types.ts";
import {
  ApiError,
  fetchBenchmarkReportMarkdown,
  resetProviderBreaker,
} from "../api/client.ts";
import { RequestLogView } from "./RequestLogView.tsx";

interface DashboardViewProps {
  status: GatewayStatusResponse;
  runs: BenchmarkRunResult[];
  authToken: string | null;
  onRequireUnlock: () => void;
  onStatusUpdated: (next: GatewayStatusResponse) => void;
  onNavigate: (tab: "benchmark" | "playground" | "faults" | "providers") => void;
}

function breakerTone(state: CircuitBreakerSnapshot["state"]): string {
  if (state === "closed") return "text-emerald-700 dark:text-emerald-400";
  if (state === "half_open") return "text-amber-700 dark:text-amber-400";
  return "text-red-700 dark:text-red-400";
}

function breakerLabel(state: CircuitBreakerSnapshot["state"]): string {
  if (state === "closed") return "Closed";
  if (state === "half_open") return "Half-Open";
  return "Open";
}

export function DashboardView({
  status,
  runs,
  authToken,
  onRequireUnlock,
  onStatusUpdated,
  onNavigate,
}: DashboardViewProps) {
  const [copiedRunId, setCopiedRunId] = useState<string | null>(null);
  const [busyBreakerId, setBusyBreakerId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const latestComparison =
    runs.find((r) => r.kind === "simulated_comparison") ?? runs[0] ?? null;

  const off = latestComparison?.failoverOff ?? null;
  const on = latestComparison?.failoverOn ?? null;

  const handleCopyMarkdown = async (runId: string) => {
    try {
      const md = await fetchBenchmarkReportMarkdown(runId);
      await navigator.clipboard.writeText(md);
      setCopiedRunId(runId);
      setTimeout(() => setCopiedRunId(null), 2000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to copy Markdown report.");
    }
  };

  const handleDownloadMarkdown = (runId: string) => {
    const link = document.createElement("a");
    link.href = `/api/benchmark/${encodeURIComponent(runId)}/report.md`;
    link.download = `failoverbench-${runId}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleResetBreaker = async (providerId: string) => {
    setBusyBreakerId(providerId);
    setActionError(null);
    try {
      const next = await resetProviderBreaker(providerId, authToken);
      onStatusUpdated(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setActionError(err instanceof Error ? err.message : "Could not reset circuit breaker.");
      }
    } finally {
      setBusyBreakerId(null);
    }
  };

  const maxLatencyScale = Math.max(
    1,
    off?.p95LatencyMs ?? 0,
    on?.p95LatencyMs ?? 0,
    off?.p50LatencyMs ?? 0,
    on?.p50LatencyMs ?? 0,
  );

  const recentTraces: GatewayTraceResult[] = status.recentLogs;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Reliability Dashboard
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Measured comparison of gateway success rate, tail latency, fallback usage, retries, circuit breakers, and estimated cost.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("benchmark")}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-700"
          >
            <Play className="h-3.5 w-3.5" />
            Run Benchmark
          </button>
          <button
            type="button"
            onClick={() => onNavigate("faults")}
            className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Configure Faults
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {actionError}
        </div>
      )}

      {/* Benchmark Comparison Summary */}
      {!latestComparison ? (
        <section className="rounded-lg border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No benchmark runs recorded in this session yet
          </h3>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600 dark:text-slate-400">
            Run a seeded simulated benchmark to measure Failover OFF versus Failover ON across identical injected failures without consuming Gemini quota.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("benchmark")}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Play className="h-3.5 w-3.5" />
              Open Benchmark Runner
            </button>
            <button
              type="button"
              onClick={() => onNavigate("playground")}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Send Single Request
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                <span
                  className={
                    latestComparison.isSimulated
                      ? "font-semibold text-amber-700 dark:text-amber-400"
                      : "font-semibold text-blue-700 dark:text-blue-400"
                  }
                >
                  {latestComparison.isSimulated
                    ? "Simulated Benchmark (Not Real Gemini)"
                    : "Live Gemini Test"}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{latestComparison.runId}</span>
                {latestComparison.seed !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Seed {latestComparison.seed}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {latestComparison.requestCount} requests/pass
                </span>
              </div>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {latestComparison.scenarioName}
              </h3>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyMarkdown(latestComparison.runId)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {copiedRunId === latestComparison.runId ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Markdown
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadMarkdown(latestComparison.runId)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Export .md
              </button>
            </div>
          </div>

          {/* Key Measured Metrics Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">Success Rate (ON vs OFF)</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {on ? `${on.successRatePct.toFixed(1)}%` : "—"}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {off
                  ? `OFF: ${off.successRatePct.toFixed(1)}% (${on ? `${on.successRatePct - off.successRatePct >= 0 ? "+" : ""}${(on.successRatePct - off.successRatePct).toFixed(1)} pts` : ""})`
                  : "Single pass"}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">p50 / p95 Latency (ON)</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {on ? `${on.p50LatencyMs} / ${on.p95LatencyMs} ms` : `${off?.p50LatencyMs ?? 0} / ${off?.p95LatencyMs ?? 0} ms`}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {off && on
                  ? `OFF: ${off.p50LatencyMs} / ${off.p95LatencyMs} ms`
                  : "Measured end-to-end"}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Fallback Rate</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {(on ?? off)?.fallbackRatePct.toFixed(1)}%
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {(on ?? off)?.fallbackCount ?? 0} of {(on ?? off)?.totalRequests ?? 0} succeeded via fallback
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Retry Overhead</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {(on ?? off)?.totalRetries ?? 0} retries
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {(on ?? off)?.totalRetryOverheadMs ?? 0} ms backoff ({(on ?? off)?.avgRetryOverheadMs ?? 0} ms/req)
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {(on ?? off)?.costLabel ?? "Estimated cost"}
              </p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                ${((on ?? off)?.totalEstimatedCostUsd ?? 0).toFixed(6)}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {off && on
                  ? `OFF: $${off.totalEstimatedCostUsd.toFixed(6)}`
                  : "From editable price table"}
              </p>
            </div>
          </div>

          {/* Visual Bar Comparison for ON vs OFF */}
          {off && on && (
            <div className="grid gap-6 border-t border-slate-200 pt-5 dark:border-slate-800 md:grid-cols-2">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Success Rate Comparison ({latestComparison.isSimulated ? "Simulated" : "Live"})
                </p>
                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Failover OFF</span>
                      <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {off.successRatePct.toFixed(1)}% ({off.successCount}/{off.totalRequests})
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded bg-slate-500 transition-all"
                        style={{ width: `${Math.min(100, off.successRatePct)}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Failover ON</span>
                      <span className="font-mono font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                        {on.successRatePct.toFixed(1)}% ({on.successCount}/{on.totalRequests})
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded bg-emerald-600 transition-all"
                        style={{ width: `${Math.min(100, on.successRatePct)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  p50 & p95 Latency Comparison (ms)
                </p>
                <div className="space-y-2.5">
                  {[
                    { label: "OFF p50", value: off.p50LatencyMs, tone: "bg-slate-400" },
                    { label: "ON p50", value: on.p50LatencyMs, tone: "bg-blue-600" },
                    { label: "OFF p95", value: off.p95LatencyMs, tone: "bg-slate-600" },
                    { label: "ON p95", value: on.p95LatencyMs, tone: "bg-blue-400" },
                  ].map((bar) => (
                    <div key={bar.label}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-400">{bar.label}</span>
                        <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {bar.value} ms
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded ${bar.tone}`}
                          style={{
                            width: `${Math.max(2, Math.round((bar.value / maxLatencyScale) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Circuit Breaker Health Per Provider */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Circuit Breaker State per Provider
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Live gateway breaker status (separate from isolated benchmark breaker passes).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("providers")}
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Manage providers & pricing
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="px-6 py-3">Provider</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Circuit State</th>
                <th className="px-4 py-3 text-right">Consecutive Failures</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {status.breakers.map((breaker) => (
                <tr key={breaker.providerId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {breaker.providerLabel}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={
                        breaker.isSimulated
                          ? "font-medium text-amber-700 dark:text-amber-400"
                          : "font-medium text-blue-700 dark:text-blue-400"
                      }
                    >
                      {breaker.isSimulated ? "Simulated" : "Live Gemini"}
                    </span>
                  </td>
                  <td className={`px-4 py-3 text-xs font-semibold ${breakerTone(breaker.state)}`}>
                    {breakerLabel(breaker.state)}
                    {breaker.cooldownRemainingMs > 0
                      ? ` (${Math.ceil(breaker.cooldownRemainingMs / 1000)}s left)`
                      : ""}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {breaker.consecutiveFailures} / {breaker.failureThreshold}
                  </td>
                  <td className="px-6 py-3 text-right">
                    {breaker.state !== "closed" || breaker.consecutiveFailures > 0 ? (
                      <button
                        type="button"
                        disabled={busyBreakerId === breaker.providerId}
                        onClick={() => void handleResetBreaker(breaker.providerId)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Nominal</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Clickable Request Log */}
      <RequestLogView
        logs={recentTraces}
        onGoToPlayground={() => onNavigate("playground")}
      />
    </div>
  );
}
