import { useEffect, useState } from "react";
import { Check, Loader2, Save, Shuffle } from "lucide-react";
import type { FaultInjectorState, ProviderFaultProfile } from "../../shared/types.ts";
import { ApiError, applyFaultPreset, updateFaultConfig } from "../api/client.ts";

interface FaultInjectorViewProps {
  faultState: FaultInjectorState;
  authToken: string | null;
  onRequireUnlock: () => void;
  onFaultStateUpdated: (next: FaultInjectorState) => void;
}

export function FaultInjectorView({
  faultState,
  authToken,
  onRequireUnlock,
  onFaultStateUpdated,
}: FaultInjectorViewProps) {
  const [draftProfiles, setDraftProfiles] = useState<ProviderFaultProfile[]>(faultState.profiles);
  const [seedText, setSeedText] = useState<string>(
    faultState.defaultSeed !== null ? String(faultState.defaultSeed) : "",
  );
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraftProfiles(faultState.profiles);
    setSeedText(faultState.defaultSeed !== null ? String(faultState.defaultSeed) : "");
  }, [faultState]);

  const updateProfileField = (
    providerId: string,
    field: keyof Omit<ProviderFaultProfile, "providerId" | "providerLabel">,
    value: number,
  ) => {
    setDraftProfiles((prev) =>
      prev.map((p) => (p.providerId === providerId ? { ...p, [field]: value } : p)),
    );
    setSavedFlag(false);
  };

  const handleApplyPreset = async (presetId: string) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const next = await applyFaultPreset(presetId, authToken);
      onFaultStateUpdated(next);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 1800);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Could not apply preset.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const defaultSeed = seedText.trim() === "" ? null : Number(seedText);
      const next = await updateFaultConfig(
        {
          defaultSeed,
          profiles: draftProfiles,
        },
        authToken,
      );
      onFaultStateUpdated(next);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 1800);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onRequireUnlock();
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Could not save fault configuration.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Fault Injector (Simulated Providers Only)
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Inject timeouts, HTTP 429 rate limits, HTTP 500 server errors, malformed payloads, and slow responses into simulated providers. Active settings apply to Gateway Playground and the Custom benchmark scenario.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Scenario Presets */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Scenario Presets
        </h3>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {faultState.presets.map((preset) => {
            const active = faultState.activeScenarioId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={saving}
                onClick={() => void handleApplyPreset(preset.id)}
                className={`rounded-lg border p-4 text-left transition-colors ${
                  active
                    ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30"
                    : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {preset.name}
                  </span>
                  {active && (
                    <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                      Active
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Per-Provider Sliders & Seed */}
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-end">
          <div className="max-w-md flex-1">
            <label
              htmlFor="fault-default-seed"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Default Random Seed (Optional — leave blank for non-deterministic runs)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="fault-default-seed"
                type="number"
                value={seedText}
                onChange={(e) => {
                  setSeedText(e.target.value);
                  setSavedFlag(false);
                }}
                placeholder="Random every time"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                aria-label="Pick random seed"
                onClick={() => {
                  setSeedText(String(Math.floor(Math.random() * 999_999) + 1));
                  setSavedFlag(false);
                }}
                className="rounded-md border border-slate-300 px-3 py-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : savedFlag ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Saved
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                Save Fault Settings
              </>
            )}
          </button>
        </div>

        <div className="space-y-4">
          {draftProfiles.map((profile) => {
            const hardFaultTotalPct = Math.round(
              (profile.timeoutRate +
                profile.rateLimit429Rate +
                profile.serverError500Rate +
                profile.malformedRate) *
                100,
            );

            return (
              <div
                key={profile.providerId}
                className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {profile.providerLabel}
                    </h4>
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Simulated provider · Combined hard-fault rate:{" "}
                      <span className="font-mono font-medium tabular-nums">
                        {Math.min(100, hardFaultTotalPct)}%
                      </span>
                      {hardFaultTotalPct > 100 && " (will normalize proportionally on save)"}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400">
                      Base Latency (ms)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={2000}
                      value={profile.baseLatencyMs}
                      onChange={(e) =>
                        updateProfileField(profile.providerId, "baseLatencyMs", Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400">
                      Latency Jitter (ms)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={profile.jitterMs}
                      onChange={(e) =>
                        updateProfileField(profile.providerId, "jitterMs", Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400">
                      Slow Response Latency (ms)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      value={profile.slowLatencyMs}
                      onChange={(e) =>
                        updateProfileField(profile.providerId, "slowLatencyMs", Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  {(
                    [
                      { key: "timeoutRate", label: "Timeout" },
                      { key: "rateLimit429Rate", label: "Rate Limit (429)" },
                      { key: "serverError500Rate", label: "Server Error (500)" },
                      { key: "malformedRate", label: "Malformed Payload" },
                      { key: "slowRate", label: "Slow Response" },
                    ] as const
                  ).map((item) => {
                    const pct = Math.round(profile[item.key] * 100);
                    return (
                      <div key={item.key}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                          <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                            {pct}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={pct}
                          onChange={(e) =>
                            updateProfileField(
                              profile.providerId,
                              item.key,
                              Number(e.target.value) / 100,
                            )
                          }
                          className="mt-2 w-full accent-blue-600"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </form>
    </div>
  );
}
