import { useState } from "react";
import { Play, Loader2 } from "lucide-react";
import type {
  GatewayTraceResult,
  ProviderConfig,
  RequestCapability,
  RoutingMode,
} from "../../shared/types.ts";
import { ApiError, sendGatewayRequest } from "../api/client.ts";
import { TraceInspector } from "./TraceInspector.tsx";

interface GatewayPlaygroundProps {
  providers: ProviderConfig[];
  geminiConfigured: boolean;
  authToken: string | null;
  onRequireUnlock: () => void;
  onRequestFinished: () => Promise<void>;
}

const SAMPLE_PROMPTS: Record<RequestCapability, string> = {
  plain_text: "Explain why exponential backoff with jitter prevents thundering herds in 2 sentences.",
  json_output: "Summarize three key causes of LLM API latency spikes in structured JSON.",
  long_context:
    "Review the following service log summary and highlight the main reliability bottleneck: " +
    "Region us-central1 reported elevated 429 rate-limit responses during peak batch ingestion, while fallback capacity remained under 18% utilization. ".repeat(
      12,
    ),
};

export function GatewayPlayground({
  providers,
  geminiConfigured,
  authToken,
  onRequireUnlock,
  onRequestFinished,
}: GatewayPlaygroundProps) {
  const [mode, setMode] = useState<RoutingMode>("simulated");
  const [requirement, setRequirement] = useState<RequestCapability>("plain_text");
  const [failoverEnabled, setFailoverEnabled] = useState(true);
  const [clientKey, setClientKey] = useState("demo-key");
  const [timeoutMs, setTimeoutMs] = useState(8000);
  const [maxRetries, setMaxRetries] = useState(2);
  const [seedText, setSeedText] = useState("");
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS.plain_text);
  const [isSending, setIsSending] = useState(false);
  const [lastTrace, setLastTrace] = useState<GatewayTraceResult | null>(null);
  const [lastHttpStatus, setLastHttpStatus] = useState<number | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);

  const activeModeProviders = providers.filter((p) => p.kind === mode && p.enabled);

  const handleRequirementChange = (next: RequestCapability) => {
    setRequirement(next);
    if (
      prompt === SAMPLE_PROMPTS.plain_text ||
      prompt === SAMPLE_PROMPTS.json_output ||
      prompt === SAMPLE_PROMPTS.long_context
    ) {
      setPrompt(SAMPLE_PROMPTS[next]);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSending(true);
    setNetworkError(null);

    try {
      const parsedSeed = seedText.trim() === "" ? undefined : Number(seedText);
      const { httpStatus, trace } = await sendGatewayRequest(
        {
          prompt,
          requirement,
          mode,
          failoverEnabled,
          clientKey: clientKey.trim() || "demo-key",
          timeoutMs,
          maxRetries,
          seed: parsedSeed,
        },
        authToken,
      );
      setLastHttpStatus(httpStatus);
      setLastTrace(trace);
      await onRequestFinished();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setNetworkError(err instanceof Error ? err.message : "Failed to reach gateway endpoint.");
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Gateway Playground
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Send a single prompt through the gateway to verify capability checks, timeouts, retries, circuit breakers, fault injection, and fallback routing.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Provider Pool
            </label>
            <div className="mt-2 inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode("simulated")}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === "simulated"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Simulated Pool
              </button>
              <button
                type="button"
                onClick={() => setMode("live")}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === "live"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                Live Gemini
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {mode === "simulated"
                ? `Using ${activeModeProviders.length} enabled simulated providers with active Fault Injector settings.`
                : geminiConfigured
                  ? "Calls real Gemini models on the server (Gemini 4 Hydrogen primary, Gemini 3.5 Flash-Lite fallback)."
                  : "GEMINI_API_KEY is not set in server environment yet."}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Request Requirement (Capability Check)
            </label>
            <div className="mt-2 inline-flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: "plain_text", label: "Plain Text" },
                  { id: "json_output", label: "JSON Output" },
                  { id: "long_context", label: "Long Context" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleRequirementChange(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    requirement === item.id
                      ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Only providers supporting this capability are eligible as primary or fallback.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label
              htmlFor="failover-toggle"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Reliability Mode
            </label>
            <button
              id="failover-toggle"
              type="button"
              onClick={() => setFailoverEnabled((prev) => !prev)}
              className={`mt-1.5 flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                failoverEnabled
                  ? "border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300"
                  : "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              <span>Failover</span>
              <span className="font-mono">{failoverEnabled ? "ON" : "OFF"}</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="timeout-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Timeout (ms)
            </label>
            <input
              id="timeout-input"
              type="number"
              min={200}
              max={30000}
              step={100}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="retries-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Max Retries
            </label>
            <input
              id="retries-input"
              type="number"
              min={0}
              max={4}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Number(e.target.value))}
              disabled={!failoverEnabled}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="client-key-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Client Key
            </label>
            <input
              id="client-key-input"
              type="text"
              maxLength={48}
              value={clientKey}
              onChange={(e) => setClientKey(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="playground-seed"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Seed (Optional)
            </label>
            <input
              id="playground-seed"
              type="number"
              value={seedText}
              onChange={(e) => setSeedText(e.target.value)}
              placeholder="Default"
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor="prompt-textarea"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Prompt
            </label>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {prompt.length} chars
            </span>
          </div>
          <textarea
            id="prompt-textarea"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter a prompt to route through FailoverBench..."
            className="mt-1.5 w-full rounded-md border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Active candidate order:{" "}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {activeModeProviders.length > 0
                ? activeModeProviders.map((p) => p.displayName).join(" -> ")
                : "None enabled"}
            </span>
          </p>

          <button
            type="submit"
            disabled={isSending}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {isSending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                Send Through Gateway
              </>
            )}
          </button>
        </div>
      </form>

      {networkError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {networkError}
        </div>
      )}

      {lastTrace && (
        <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Latest Gateway Result
            </h3>
            {lastHttpStatus !== null && (
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                HTTP {lastHttpStatus}
              </span>
            )}
          </div>
          <TraceInspector trace={lastTrace} />
        </section>
      )}
    </div>
  );
}
