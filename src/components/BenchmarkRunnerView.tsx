import { useState } from "react";
import { Check, Copy, Download, Loader2, Play, Shuffle, ShieldAlert } from "lucide-react";
import type {
  BenchmarkCapabilityMode,
  BenchmarkRunResult,
  FaultInjectorState,
  GatewayStatusResponse,
  RequestCapability,
} from "../../shared/types.ts";
import {
  ApiError,
  fetchBenchmarkReportMarkdown,
  runLiveGeminiBenchmark,
  runSimulatedBenchmark,
} from "../api/client.ts";

interface BenchmarkRunnerViewProps {
  faultState: FaultInjectorState;
  status: GatewayStatusResponse;
  runs: BenchmarkRunResult[];
  authToken: string | null;
  onRequireUnlock: () => void;
  onRunCompleted: (run: BenchmarkRunResult, nextStatus: GatewayStatusResponse) => void;
}

export function BenchmarkRunnerView({
  faultState,
  status,
  runs,
  authToken,
  onRequireUnlock,
  onRunCompleted,
}: BenchmarkRunnerViewProps) {
  const [scenarioId, setScenarioId] = useState(faultState.activeScenarioId || "primary-outage");
  const [requestCount, setRequestCount] = useState(40);
  const [requirement, setRequirement] = useState<BenchmarkCapabilityMode>("json_output");
  const [seedInput, setSeedInput] = useState(
    faultState.defaultSeed !== null ? String(faultState.defaultSeed) : "42",
  );
  const [timeoutMs, setTimeoutMs] = useState(260);
  const [maxRetries, setMaxRetries] = useState(2);
  const [runningSim, setRunningSim] = useState(false);

  // Separate hard-capped Live Gemini test state
  const [liveCount, setLiveCount] = useState(2);
  const [liveRequirement, setLiveRequirement] = useState<RequestCapability>("plain_text");
  const [liveFailover, setLiveFailover] = useState(true);
  const [runningLive, setRunningLive] = useState(false);

  const [selectedRunId, setSelectedRunId] = useState<string | null>(runs[0]?.runId ?? null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeRun =
    runs.find((r) => r.runId === selectedRunId) ?? runs[0] ?? null;

  const handleScenarioChange = (nextId: string) => {
    setScenarioId(nextId);
    const preset = faultState.presets.find((p) => p.id === nextId);
    if (preset) {
      setTimeoutMs(preset.recommendedTimeoutMs);
    }
  };

  const handleRunSimulated = async (event: React.FormEvent) => {
    event.preventDefault();
    setRunningSim(true);
    setErrorMsg(null);
    try {
      const parsedSeed = seedInput.trim() === "" ? undefined : Number(seedInput);
      const { run, status: nextStatus } = await runSimulatedBenchmark(
        {
          requestCount,
          scenarioId,
          requirement,
          seed: parsedSeed,
          timeoutMs,
          maxRetries,
        },
        authToken,
      );
      setSelectedRunId(run.runId);
      onRunCompleted(run, nextStatus);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Benchmark run failed.");
      }
    } finally {
      setRunningSim(false);
    }
  };

  const handleRunLive = async (event: React.FormEvent) => {
    event.preventDefault();
    setRunningLive(true);
    setErrorMsg(null);
    try {
      const { run, status: nextStatus } = await runLiveGeminiBenchmark(
        {
          requestCount: liveCount,
          requirement: liveRequirement,
          failoverEnabled: liveFailover,
          timeoutMs: 12000,
          maxRetries: 1,
        },
        authToken,
      );
      setSelectedRunId(run.runId);
      onRunCompleted(run, nextStatus);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Live Gemini test failed.");
      }
    } finally {
      setRunningLive(false);
    }
  };

  const handleCopyReport = async (runId: string) => {
    try {
      const md = await fetchBenchmarkReportMarkdown(runId);
      await navigator.clipboard.writeText(md);
      setCopiedId(runId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not copy Markdown report.");
    }
  };

  const handleDownloadReport = (runId: string) => {
    const link = document.createElement("a");
    link.href = `/api/benchmark/${encodeURIComponent(runId)}/report.md`;
    link.download = `failoverbench-${runId}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Benchmark Runner
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Run N requests under identical seeded faults with Failover OFF and Failover ON, compare real measured outcomes, and export a Markdown report.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Main Simulated Benchmark Form */}
      <form
        onSubmit={handleRunSimulated}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Simulated ON vs. OFF Comparison
            </h3>
            <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">
              Runs against Simulated providers only so your Gemini API quota is never consumed. Hard cap: {status.limits.maxSimulatedBenchmarkRequests} requests per pass.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="bench-scenario"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Fault Scenario
            </label>
            <select
              id="bench-scenario"
              value={scenarioId}
              onChange={(e) => handleScenarioChange(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {faultState.presets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
              <option value="custom">Custom Fault Injector Settings (Simulated)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="bench-count"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Requests per Pass (1–{status.limits.maxSimulatedBenchmarkRequests})
            </label>
            <input
              id="bench-count"
              type="number"
              min={1}
              max={status.limits.maxSimulatedBenchmarkRequests}
              value={requestCount}
              onChange={(e) => setRequestCount(Number(e.target.value))}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bench-req"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Workload Capability
            </label>
            <select
              id="bench-req"
              value={requirement}
              onChange={(e) => setRequirement(e.target.value as BenchmarkCapabilityMode)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="plain_text">Plain Text</option>
              <option value="json_output">JSON Output (Validates Schema)</option>
              <option value="long_context">Long Context</option>
              <option value="mixed">Mixed Workload</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="bench-seed"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Random Seed (for repeatability)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="bench-seed"
                type="number"
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                placeholder="Auto"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                aria-label="Generate random seed"
                onClick={() => setSeedInput(String(Math.floor(Math.random() * 999_999) + 1))}
                className="rounded-md border border-slate-300 px-2.5 py-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="bench-timeout"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Per-Attempt Timeout (ms)
            </label>
            <input
              id="bench-timeout"
              type="number"
              min={100}
              max={10000}
              step={20}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="bench-retries"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Max Retries (Failover ON pass)
            </label>
            <input
              id="bench-retries"
              type="number"
              min={0}
              max={4}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Number(e.target.value))}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Executes {requestCount} requests with Failover OFF, then {requestCount} identical seeded requests with Failover ON.
          </p>
          <button
            type="submit"
            disabled={runningSim}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {runningSim ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running ON & OFF...
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Run Simulated Benchmark
              </>
            )}
          </button>
        </div>
      </form>

      {/* Active Run Results & Report Export */}
      {activeRun && (
        <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <span
                  className={
                    activeRun.isSimulated
                      ? "font-semibold text-amber-700 dark:text-amber-400"
                      : "font-semibold text-blue-700 dark:text-blue-400"
                  }
                >
                  {activeRun.isSimulated ? "Simulated Run" : "Live Gemini Run"}
                </span>
                {" · "}
                <span className="font-mono">{activeRun.runId}</span>
                {activeRun.seed !== null ? ` · Seed ${activeRun.seed}` : ""}
                {" · "}
                {new Date(activeRun.createdAt).toLocaleString()}
              </p>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {activeRun.scenarioName}
              </h3>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyReport(activeRun.runId)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {copiedId === activeRun.runId ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied Markdown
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
                onClick={() => handleDownloadReport(activeRun.runId)}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Download className="h-3.5 w-3.5" />
                Download .md Report
              </button>
            </div>
          </div>

          {activeRun.failoverOff && activeRun.failoverOn ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2.5 pr-4">Metric</th>
                    <th className="px-4 py-2.5 text-right">Failover OFF</th>
                    <th className="px-4 py-2.5 text-right">Failover ON</th>
                    <th className="py-2.5 pl-4 text-right">Delta (ON - OFF)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono text-xs tabular-nums dark:divide-slate-800">
                  {[
                    {
                      label: "Success Rate",
                      off: `${activeRun.failoverOff.successRatePct.toFixed(1)}%`,
                      on: `${activeRun.failoverOn.successRatePct.toFixed(1)}%`,
                      delta: `${activeRun.failoverOn.successRatePct - activeRun.failoverOff.successRatePct >= 0 ? "+" : ""}${(activeRun.failoverOn.successRatePct - activeRun.failoverOff.successRatePct).toFixed(1)}%`,
                    },
                    {
                      label: "Succeeded / Total",
                      off: `${activeRun.failoverOff.successCount} / ${activeRun.failoverOff.totalRequests}`,
                      on: `${activeRun.failoverOn.successCount} / ${activeRun.failoverOn.totalRequests}`,
                      delta: `${activeRun.failoverOn.successCount - activeRun.failoverOff.successCount >= 0 ? "+" : ""}${activeRun.failoverOn.successCount - activeRun.failoverOff.successCount}`,
                    },
                    {
                      label: "p50 Latency",
                      off: `${activeRun.failoverOff.p50LatencyMs} ms`,
                      on: `${activeRun.failoverOn.p50LatencyMs} ms`,
                      delta: `${activeRun.failoverOn.p50LatencyMs - activeRun.failoverOff.p50LatencyMs >= 0 ? "+" : ""}${activeRun.failoverOn.p50LatencyMs - activeRun.failoverOff.p50LatencyMs} ms`,
                    },
                    {
                      label: "p95 Latency",
                      off: `${activeRun.failoverOff.p95LatencyMs} ms`,
                      on: `${activeRun.failoverOn.p95LatencyMs} ms`,
                      delta: `${activeRun.failoverOn.p95LatencyMs - activeRun.failoverOff.p95LatencyMs >= 0 ? "+" : ""}${activeRun.failoverOn.p95LatencyMs - activeRun.failoverOff.p95LatencyMs} ms`,
                    },
                    {
                      label: "Fallback Rate",
                      off: `${activeRun.failoverOff.fallbackRatePct.toFixed(1)}%`,
                      on: `${activeRun.failoverOn.fallbackRatePct.toFixed(1)}%`,
                      delta: `+${activeRun.failoverOn.fallbackRatePct.toFixed(1)}%`,
                    },
                    {
                      label: "Retries / Backoff Overhead",
                      off: `${activeRun.failoverOff.totalRetries} (${activeRun.failoverOff.totalRetryOverheadMs} ms)`,
                      on: `${activeRun.failoverOn.totalRetries} (${activeRun.failoverOn.totalRetryOverheadMs} ms)`,
                      delta: `+${activeRun.failoverOn.totalRetryOverheadMs} ms`,
                    },
                    {
                      label: "Circuit Breaker Skips",
                      off: String(activeRun.failoverOff.circuitBreakerTrips),
                      on: String(activeRun.failoverOn.circuitBreakerTrips),
                      delta: `+${activeRun.failoverOn.circuitBreakerTrips}`,
                    },
                    {
                      label: `Total Cost (${activeRun.failoverOn.costLabel})`,
                      off: `$${activeRun.failoverOff.totalEstimatedCostUsd.toFixed(6)}`,
                      on: `$${activeRun.failoverOn.totalEstimatedCostUsd.toFixed(6)}`,
                      delta: `${activeRun.failoverOn.totalEstimatedCostUsd - activeRun.failoverOff.totalEstimatedCostUsd >= 0 ? "+" : ""}$${(activeRun.failoverOn.totalEstimatedCostUsd - activeRun.failoverOff.totalEstimatedCostUsd).toFixed(6)}`,
                    },
                  ].map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 pr-4 font-sans font-medium text-slate-700 dark:text-slate-300">
                        {row.label}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-400">
                        {row.off}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {row.on}
                      </td>
                      <td className="py-2.5 pl-4 text-right text-slate-700 dark:text-slate-300">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            (() => {
              const single = activeRun.failoverOn ?? activeRun.failoverOff;
              if (!single) return null;
              return (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Success Rate</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {single.successRatePct.toFixed(1)}% ({single.successCount}/{single.totalRequests})
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">p50 / p95 Latency</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {single.p50LatencyMs} / {single.p95LatencyMs} ms
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Fallback / Retries</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {single.fallbackCount} fallback · {single.totalRetries} retries
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{single.costLabel}</p>
                    <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      ${single.totalEstimatedCostUsd.toFixed(6)}
                    </p>
                  </div>
                </div>
              );
            })()
          )}
        </section>
      )}

      {/* Session Run History */}
      {runs.length > 1 && (
        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-6 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Session Benchmark History ({runs.length} runs in memory)
            </h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {runs.map((r) => (
              <button
                key={r.runId}
                type="button"
                onClick={() => setSelectedRunId(r.runId)}
                className={`flex w-full items-center justify-between px-6 py-3 text-left text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                  activeRun?.runId === r.runId ? "bg-slate-50 dark:bg-slate-800/40" : ""
                }`}
              >
                <div>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {r.scenarioName}
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                  <span
                    className={
                      r.isSimulated
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-blue-700 dark:text-blue-400"
                    }
                  >
                    {r.isSimulated ? "Simulated" : "Live Gemini"}
                  </span>
                  {r.seed !== null && (
                    <span className="ml-2 font-mono text-slate-500 dark:text-slate-400">
                      seed {r.seed}
                    </span>
                  )}
                </div>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {r.failoverOff && r.failoverOn
                    ? `OFF ${r.failoverOff.successRatePct.toFixed(0)}% -> ON ${r.failoverOn.successRatePct.toFixed(0)}%`
                    : `${(r.failoverOn ?? r.failoverOff)?.successRatePct.toFixed(0) ?? 0}%`}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Hard-Capped Live Gemini Test Section */}
      <form
        onSubmit={handleRunLive}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Live Gemini Verification Test (Hard-Capped at {status.limits.maxLiveBenchmarkRequests} Requests)
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Sends a small live batch to real Gemini models on the server (Gemini 4 Hydrogen primary, Gemini 3.5 Flash-Lite fallback). Kept strictly capped to protect your free-tier quota.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="live-count"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Live Requests (1–{status.limits.maxLiveBenchmarkRequests})
            </label>
            <input
              id="live-count"
              type="number"
              min={1}
              max={status.limits.maxLiveBenchmarkRequests}
              value={liveCount}
              onChange={(e) => setLiveCount(Number(e.target.value))}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="live-req"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Capability
            </label>
            <select
              id="live-req"
              value={liveRequirement}
              onChange={(e) => setLiveRequirement(e.target.value as RequestCapability)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="plain_text">Plain Text</option>
              <option value="json_output">JSON Output</option>
              <option value="long_context">Long Context</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="live-failover"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Failover Policy
            </label>
            <button
              id="live-failover"
              type="button"
              onClick={() => setLiveFailover((v) => !v)}
              className="mt-1.5 flex w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <span>Fallback to Flash-Lite</span>
              <span className="font-mono">{liveFailover ? "ON" : "OFF"}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {status.geminiConfigured
              ? "Server GEMINI_API_KEY detected. Live calls never expose keys to the browser."
              : "GEMINI_API_KEY is not configured in server environment yet."}
          </p>
          <button
            type="submit"
            disabled={runningLive}
            className="inline-flex items-center gap-2 rounded-md border border-slate-900 bg-slate-900 px-4 py-2 text-xs font-medium text-white whitespace-nowrap hover:bg-slate-800 disabled:opacity-60 dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            {runningLive ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running Live Test...
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Run Live Gemini Test ({liveCount})
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
