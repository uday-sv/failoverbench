import type {
  AuthStatusResponse,
  BenchmarkRunRequest,
  BenchmarkRunResult,
  FaultInjectorState,
  GatewayRequestInput,
  GatewayStatusResponse,
  GatewayTraceResult,
  LiveBenchmarkRequest,
  ProviderFaultProfile,
} from "../../shared/types.ts";

export class ApiError extends Error {
  public readonly status: number;
  public readonly errorCode?: string;

  constructor(status: number, message: string, errorCode?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errorCode = errorCode;
  }
}

function buildHeaders(authToken: string | null, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

async function parseError(res: Response, fallback: string): Promise<ApiError> {
  const data = (await res.json().catch(() => ({}))) as {
    errorMessage?: string;
    errorCode?: string;
  };
  return new ApiError(res.status, data.errorMessage ?? fallback, data.errorCode);
}

export async function fetchAuthStatus(authToken: string | null): Promise<AuthStatusResponse> {
  const res = await fetch("/api/auth/status", {
    headers: buildHeaders(authToken),
  });
  if (!res.ok) throw await parseError(res, `Failed to load auth status (${res.status})`);
  return (await res.json()) as AuthStatusResponse;
}

export async function setupPreviewAccessCode(
  code: string,
): Promise<{ token: string; status: AuthStatusResponse }> {
  const res = await fetch("/api/auth/setup", {
    method: "POST",
    headers: buildHeaders(null, true),
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw await parseError(res, "Could not set preview access code.");
  return (await res.json()) as { token: string; status: AuthStatusResponse };
}

export async function unlockWithAccessCode(
  code: string,
): Promise<{ token: string; status: AuthStatusResponse }> {
  const res = await fetch("/api/auth/unlock", {
    method: "POST",
    headers: buildHeaders(null, true),
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw await parseError(res, "Invalid access code.");
  return (await res.json()) as { token: string; status: AuthStatusResponse };
}

export async function lockSession(authToken: string | null): Promise<AuthStatusResponse> {
  const res = await fetch("/api/auth/lock", {
    method: "POST",
    headers: buildHeaders(authToken),
  });
  if (!res.ok) throw await parseError(res, "Failed to lock session.");
  const data = (await res.json()) as { status: AuthStatusResponse };
  return data.status;
}

export async function fetchGatewayStatus(): Promise<GatewayStatusResponse> {
  const res = await fetch("/api/gateway/status");
  if (!res.ok) throw await parseError(res, `Failed to load gateway status (${res.status})`);
  return (await res.json()) as GatewayStatusResponse;
}

export async function fetchFaultConfig(): Promise<FaultInjectorState> {
  const res = await fetch("/api/faults/config");
  if (!res.ok) throw await parseError(res, `Failed to load fault injector config (${res.status})`);
  return (await res.json()) as FaultInjectorState;
}

export async function fetchBenchmarkRuns(): Promise<BenchmarkRunResult[]> {
  const res = await fetch("/api/benchmark/runs");
  if (!res.ok) throw await parseError(res, `Failed to load benchmark runs (${res.status})`);
  const data = (await res.json()) as { runs: BenchmarkRunResult[] };
  return data.runs;
}

export async function fetchBenchmarkReportMarkdown(runId: string): Promise<string> {
  const res = await fetch(`/api/benchmark/${encodeURIComponent(runId)}/report.md`);
  if (!res.ok) throw await parseError(res, `Failed to export report (${res.status})`);
  return await res.text();
}

export async function sendGatewayRequest(
  input: GatewayRequestInput,
  authToken: string | null,
): Promise<{ httpStatus: number; trace: GatewayTraceResult }> {
  const res = await fetch("/api/gateway/complete", {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify(input),
  });
  if (res.status === 401) {
    throw await parseError(res, "Access code required.");
  }
  const data = (await res.json()) as GatewayTraceResult;
  return { httpStatus: res.status, trace: data };
}

export async function updateFaultConfig(
  payload: {
    defaultSeed?: number | null;
    profiles?: Array<Partial<ProviderFaultProfile> & { providerId: string }>;
  },
  authToken: string | null,
): Promise<FaultInjectorState> {
  const res = await fetch("/api/faults/config", {
    method: "PUT",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseError(res, "Could not update fault injector settings.");
  return (await res.json()) as FaultInjectorState;
}

export async function applyFaultPreset(
  presetId: string,
  authToken: string | null,
): Promise<FaultInjectorState> {
  const res = await fetch("/api/faults/preset", {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify({ presetId }),
  });
  if (!res.ok) throw await parseError(res, "Could not apply fault scenario preset.");
  return (await res.json()) as FaultInjectorState;
}

export async function runSimulatedBenchmark(
  input: BenchmarkRunRequest,
  authToken: string | null,
): Promise<{ run: BenchmarkRunResult; status: GatewayStatusResponse }> {
  const res = await fetch("/api/benchmark/run", {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await parseError(res, "Benchmark run failed.");
  return (await res.json()) as { run: BenchmarkRunResult; status: GatewayStatusResponse };
}

export async function runLiveGeminiBenchmark(
  input: LiveBenchmarkRequest,
  authToken: string | null,
): Promise<{ run: BenchmarkRunResult; status: GatewayStatusResponse }> {
  const res = await fetch("/api/benchmark/live", {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await parseError(res, "Live Gemini test failed.");
  return (await res.json()) as { run: BenchmarkRunResult; status: GatewayStatusResponse };
}

export async function updatePricingEstimates(
  updates: Array<{ providerId: string; inputPer1MUsd: number; outputPer1MUsd: number }>,
  authToken: string | null,
): Promise<GatewayStatusResponse> {
  const res = await fetch("/api/pricing", {
    method: "PUT",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify({ updates }),
  });
  if (!res.ok) throw await parseError(res, "Could not save pricing estimates.");
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}

export async function toggleProviderEnabled(
  providerId: string,
  enabled: boolean,
  authToken: string | null,
): Promise<GatewayStatusResponse> {
  const res = await fetch(`/api/providers/${encodeURIComponent(providerId)}/toggle`, {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) throw await parseError(res, `Failed to update provider (${res.status})`);
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}

export async function resetProviderBreaker(
  providerId: string,
  authToken: string | null,
): Promise<GatewayStatusResponse> {
  const res = await fetch(`/api/providers/${encodeURIComponent(providerId)}/reset-breaker`, {
    method: "POST",
    headers: buildHeaders(authToken),
  });
  if (!res.ok) throw await parseError(res, `Failed to reset breaker (${res.status})`);
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}

export async function resetClientLimits(
  clientKey: string,
  authToken: string | null,
): Promise<GatewayStatusResponse> {
  const res = await fetch("/api/limits/reset", {
    method: "POST",
    headers: buildHeaders(authToken, true),
    body: JSON.stringify({ clientKey }),
  });
  if (!res.ok) throw await parseError(res, `Failed to reset limits (${res.status})`);
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}
