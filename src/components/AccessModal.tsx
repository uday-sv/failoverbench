import { useState } from "react";
import { KeyRound, Loader2, X } from "lucide-react";
import type { AuthStatusResponse } from "../../shared/types.ts";
import { setupPreviewAccessCode, unlockWithAccessCode } from "../api/client.ts";

interface AccessModalProps {
  open: boolean;
  authStatus: AuthStatusResponse;
  onClose: () => void;
  onUnlocked: (token: string, nextStatus: AuthStatusResponse) => void;
}

export function AccessModal({
  open,
  authStatus,
  onClose,
  onUnlocked,
}: AccessModalProps) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const isFirstRunSetup = authStatus.mode === "preview_unclaimed";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = isFirstRunSetup
        ? await setupPreviewAccessCode(code)
        : await unlockWithAccessCode(code);
      setCode("");
      onUnlocked(result.token, result.status);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isFirstRunSetup ? "Set Preview Access Code" : "Unlock Gateway & Benchmarks"}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close unlock dialog"
            onClick={onClose}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {authStatus.note}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="access-code-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              {isFirstRunSetup
                ? "Choose a temporary preview access code (4–64 chars)"
                : "Server Access Code"}
            </label>
            <input
              id="access-code-input"
              type="password"
              autoFocus
              required
              minLength={isFirstRunSetup ? 4 : 1}
              maxLength={64}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={isFirstRunSetup ? "e.g. bench-demo-2026" : "Enter access code"}
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-red-700 dark:text-red-400">{errorMsg}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isFirstRunSetup ? "Set Code & Unlock" : "Unlock Session"}
            </button>
          </div>
        </form>

        <p className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          Your session token stays in browser memory only and clears when you refresh or lock. Never stored in localStorage.
        </p>
      </div>
    </div>
  );
}
