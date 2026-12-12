import { useState } from "react";
import { X } from "lucide-react";
import type { GatewayTraceResult } from "../../shared/types.ts";
import { TraceInspector } from "./TraceInspector.tsx";

interface RequestLogViewProps {
  logs: GatewayTraceResult[];
  onGoToPlayground: () => void;
}

type LogFilter = "all" | "failed" | "fallback" | "simulated" | "live";

export function RequestLogView({ logs, onGoToPlayground }: RequestLogViewProps) {
  const [filter, setFilter] = useState<LogFilter>("all");
  const [selected, setSelected] = useState<GatewayTraceResult | null>(null);

  const filteredLogs = logs.filter((entry) => {
    if (filter === "failed") return !entry.success;
    if (filter === "fallback") return entry.fallbackUsed;
    if (filter === "simulated") return entry.isSimulated;
    if (filter === "live") return !entry.isSimulated;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Request Log
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Click any request row to inspect every provider tried, retries, backoff waits, fallback decisions, and estimated cost.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              { id: "all", label: "All" },
              { id: "failed", label: "Failed" },
              { id: "fallback", label: "Fallback" },
              { id: "simulated", label: "Simulated" },
              { id: "live", label: "Live Gemini" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No matching requests logged yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Send a prompt in the Gateway Playground to record traces in server memory.
          </p>
          <button
            type="button"
            onClick={onGoToPlayground}
            className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            Open Gateway Playground
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Mode & Need</th>
                  <th className="px-4 py-3">Providers Tried</th>
                  <th className="px-4 py-3 text-right">Retries</th>
                  <th className="px-4 py-3">Fallback</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredLogs.map((entry) => (
                  <tr
                    key={entry.requestId}
                    onClick={() => setSelected(entry)}
                    className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap dark:text-slate-400">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          entry.isSimulated
                            ? "font-medium text-amber-700 dark:text-amber-400"
                            : "font-medium text-blue-700 dark:text-blue-400"
                        }
                      >
                        {entry.isSimulated ? "Simulated" : "Live Gemini"}
                      </span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {entry.requirement.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      {entry.providersTried.length > 0
                        ? entry.providersTried.join(" -> ")
                        : "Rejected pre-call"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {entry.retryCount}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      {entry.fallbackUsed ? "Yes" : "No"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {entry.totalLatencyMs} ms
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      <span
                        className={
                          entry.success
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-red-700 dark:text-red-400"
                        }
                      >
                        {entry.success ? "Success" : entry.errorCode ?? "Failed"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      ${entry.estimatedCostUsd.toFixed(6)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-950/50"
          onClick={() => setSelected(null)}
        >
          <div
            className="h-full w-full max-w-2xl overflow-y-auto border-l border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-6 flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Request Trace Details
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {selected.requestId} · {new Date(selected.timestamp).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close trace drawer"
                onClick={() => setSelected(null)}
                className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <TraceInspector trace={selected} />
          </div>
        </div>
      )}
    </div>
  );
}
