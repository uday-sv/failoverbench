import type { AttemptTrace, GatewayTraceResult } from "../../shared/types.ts";

interface TraceInspectorProps {
  trace: GatewayTraceResult;
}

function formatUsd(value: number): string {
  if (value === 0) return "$0.000000";
  return `$${value.toFixed(6)}`;
}

function attemptStatusLabel(status: AttemptTrace["status"]): {
  text: string;
  tone: string;
} {
  switch (status) {
    case "success":
      return { text: "Succeeded", tone: "text-emerald-700 dark:text-emerald-400" };
    case "failed":
      return { text: "Failed", tone: "text-red-700 dark:text-red-400" };
    case "skipped_circuit_open":
      return { text: "Skipped (Circuit Open)", tone: "text-amber-700 dark:text-amber-400" };
    case "skipped_capability":
      return { text: "Skipped (Capability Mismatch)", tone: "text-slate-600 dark:text-slate-400" };
  }
}

export function TraceInspector({ trace }: TraceInspectorProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 border-y border-slate-200 py-4 dark:border-slate-800 sm:grid-cols-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Outcome</p>
          <p
            className={`mt-1 text-sm font-semibold ${
              trace.success
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-700 dark:text-red-400"
            }`}
          >
            {trace.success ? "Success" : `Failed (${trace.errorCode ?? "ERROR"})`}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Latency</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {trace.totalLatencyMs} ms
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Retries / Fallback</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {trace.retryCount} retries · {trace.fallbackUsed ? "Fallback used" : "Primary only"}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{trace.costLabel}</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatUsd(trace.estimatedCostUsd)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-mono">{trace.requestId}</span>
        <span aria-hidden="true">·</span>
        <span className={trace.isSimulated ? "font-medium text-amber-700 dark:text-amber-400" : "font-medium text-blue-700 dark:text-blue-400"}>
          {trace.isSimulated ? "Simulated run" : "Live Gemini"}
        </span>
        <span aria-hidden="true">·</span>
        <span>Need: {trace.requirement.replace("_", " ")}</span>
        <span aria-hidden="true">·</span>
        <span>Failover: {trace.failoverEnabled ? "ON" : "OFF"}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">
          Est. tokens: {trace.estimatedTokens.input} in / {trace.estimatedTokens.output} out
        </span>
      </div>

      {trace.errorMessage && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <p className="font-medium">{trace.errorCode ?? "Request Failed"}</p>
          <p className="mt-1">{trace.errorMessage}</p>
        </div>
      )}

      {trace.answerText && (
        <div>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Response from {trace.finalProviderLabel}
            </span>
            {trace.isSimulated && (
              <span className="font-medium text-amber-700 dark:text-amber-400">
                Simulated output — not from a real Gemini model
              </span>
            )}
          </div>
          <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
            {trace.answerText}
          </pre>
        </div>
      )}

      <div>
        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Execution Trace ({trace.attempts.length} {trace.attempts.length === 1 ? "step" : "steps"})
        </h4>
        {trace.attempts.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Request was rejected before any provider call (input validation or rate limit).
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {trace.attempts.map((attempt) => {
              const label = attemptStatusLabel(attempt.status);
              return (
                <div
                  key={`${trace.requestId}-${attempt.attemptNumber}`}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-sm">
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        #{attempt.attemptNumber}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {attempt.providerLabel}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      <span className={`text-xs font-medium ${label.tone}`}>{label.text}</span>
                    </div>
                    {attempt.errorMessage && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        {attempt.errorCode ? `${attempt.errorCode}: ` : ""}
                        {attempt.errorMessage}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {attempt.backoffBeforeMs > 0 && (
                      <span>backoff +{attempt.backoffBeforeMs}ms</span>
                    )}
                    <span>{attempt.durationMs}ms</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
