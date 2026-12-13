import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Gauge,
  Lock,
  Menu,
  Moon,
  RefreshCw,
  Server,
  Sun,
  Unlock,
  X,
} from "lucide-react";
import type {
  AuthStatusResponse,
  BenchmarkRunResult,
  FaultInjectorState,
  GatewayStatusResponse,
} from "../shared/types.ts";
import {
  fetchAuthStatus,
  fetchBenchmarkRuns,
  fetchFaultConfig,
  fetchGatewayStatus,
  lockSession,
} from "./api/client.ts";
import { AccessModal } from "./components/AccessModal.tsx";
import { BenchmarkRunnerView } from "./components/BenchmarkRunnerView.tsx";
import { DashboardView } from "./components/DashboardView.tsx";
import { FaultInjectorView } from "./components/FaultInjectorView.tsx";
import { GatewayPlayground } from "./components/GatewayPlayground.tsx";
import { LimitationsView } from "./components/LimitationsView.tsx";
import { ProvidersView } from "./components/ProvidersView.tsx";

type ActiveTab =
  | "dashboard"
  | "benchmark"
  | "faults"
  | "playground"
  | "providers"
  | "limitations";

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof BarChart3 }> = [
  { id: "dashboard", label: "Dashboard", icon: BarChart3 },
  { id: "benchmark", label: "Benchmark Runner", icon: Gauge },
  { id: "faults", label: "Fault Injector", icon: AlertTriangle },
  { id: "playground", label: "Gateway Playground", icon: Activity },
  { id: "providers", label: "Providers & Pricing", icon: Server },
  { id: "limitations", label: "Limitations", icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("failoverbench-theme") === "dark";
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Session token is held exclusively in React memory (never persisted in localStorage/sessionStorage).
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);

  const [status, setStatus] = useState<GatewayStatusResponse | null>(null);
  const [faultState, setFaultState] = useState<FaultInjectorState | null>(null);
  const [runs, setRuns] = useState<BenchmarkRunResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    window.localStorage.setItem("failoverbench-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const refreshAll = useCallback(async () => {
    try {
      const [gatewayData, faultData, runsData, authData] = await Promise.all([
        fetchGatewayStatus(),
        fetchFaultConfig(),
        fetchBenchmarkRuns(),
        fetchAuthStatus(authToken),
      ]);
      setStatus(gatewayData);
      setFaultState(faultData);
      setRuns(runsData);
      setAuthStatus(authData);
      if (!authData.unlocked && authToken) {
        setAuthToken(null);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load application state.");
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleLock = async () => {
    try {
      const next = await lockSession(authToken);
      setAuthToken(null);
      setAuthStatus(next);
    } catch {
      setAuthToken(null);
    }
  };

  const activeNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? "Dashboard";

  const isUnlocked = Boolean(authStatus?.unlocked && authToken);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex h-14 items-center border-b border-slate-200 px-6 dark:border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-100">
            FailoverBench
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
          In-memory server state resets on restart. Simulated providers and estimated costs are labelled explicitly.
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex w-64 flex-col bg-white dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
              <span className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                FailoverBench
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
                      isActive
                        ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-medium text-slate-500 whitespace-nowrap dark:text-slate-400">
                FailoverBench
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isUnlocked ? (
              <button
                type="button"
                onClick={() => void handleLock()}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 whitespace-nowrap transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlocked
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setUnlockModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-700"
              >
                <Lock className="h-3.5 w-3.5" />
                Unlock
              </button>
            )}

            <button
              type="button"
              aria-label="Refresh status"
              onClick={() => void refreshAll()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => setDarkMode((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{darkMode ? "Light" : "Dark"}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {/* Concise State & Access Notice Bar */}
          {status && (
            <div className="mb-6 flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 sm:flex-row sm:items-center">
              <span>{status.stateNotice}</span>
              {!isUnlocked && (
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(true)}
                  className="shrink-0 font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  {authStatus?.mode === "preview_unclaimed"
                    ? "Set preview access code to run requests"
                    : "Unlock with access code to run requests"}
                </button>
              )}
            </div>
          )}

          {loadError && (
            <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {loadError}
            </div>
          )}

          {loading || !status || !faultState ? (
            <div className="space-y-4">
              <div className="h-8 w-64 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-64 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
            </div>
          ) : (
            <>
              {activeTab === "dashboard" && (
                <DashboardView
                  status={status}
                  runs={runs}
                  authToken={authToken}
                  onRequireUnlock={() => setUnlockModalOpen(true)}
                  onStatusUpdated={(next) => setStatus(next)}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === "benchmark" && (
                <BenchmarkRunnerView
                  faultState={faultState}
                  status={status}
                  runs={runs}
                  authToken={authToken}
                  onRequireUnlock={() => setUnlockModalOpen(true)}
                  onRunCompleted={(run, nextStatus) => {
                    setRuns((prev) => [run, ...prev.filter((r) => r.runId !== run.runId)]);
                    setStatus(nextStatus);
                  }}
                />
              )}

              {activeTab === "faults" && (
                <FaultInjectorView
                  faultState={faultState}
                  authToken={authToken}
                  onRequireUnlock={() => setUnlockModalOpen(true)}
                  onFaultStateUpdated={(next) => setFaultState(next)}
                />
              )}

              {activeTab === "playground" && (
                <GatewayPlayground
                  providers={status.providers}
                  geminiConfigured={status.geminiConfigured}
                  authToken={authToken}
                  onRequireUnlock={() => setUnlockModalOpen(true)}
                  onRequestFinished={refreshAll}
                />
              )}

              {activeTab === "providers" && (
                <ProvidersView
                  providers={status.providers}
                  breakers={status.breakers}
                  rateLimits={status.rateLimits}
                  authToken={authToken}
                  onRequireUnlock={() => setUnlockModalOpen(true)}
                  onStatusUpdated={(next) => setStatus(next)}
                />
              )}

              {activeTab === "limitations" && <LimitationsView />}
            </>
          )}
        </main>
      </div>

      {authStatus && (
        <AccessModal
          open={unlockModalOpen}
          authStatus={authStatus}
          onClose={() => setUnlockModalOpen(false)}
          onUnlocked={(token, nextStatus) => {
            setAuthToken(token);
            setAuthStatus(nextStatus);
          }}
        />
      )}
    </div>
  );
}
