import type {
  GatewayRequestInput,
  GatewayStatusResponse,
  GatewayTraceResult,
} from "../../shared/types.ts";

export async function fetchGatewayStatus(): Promise<GatewayStatusResponse> {
  const res = await fetch("/api/gateway/status");
  if (!res.ok) {
    throw new Error(`Failed to load gateway status (${res.status})`);
  }
  return (await res.json()) as GatewayStatusResponse;
}

export async function sendGatewayRequest(
  input: GatewayRequestInput,
): Promise<{ httpStatus: number; trace: GatewayTraceResult }> {
  const res = await fetch("/api/gateway/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as GatewayTraceResult;
  return { httpStatus: res.status, trace: data };
}

export async function toggleProviderEnabled(
  providerId: string,
  enabled: boolean,
): Promise<GatewayStatusResponse> {
  const res = await fetch(`/api/providers/${encodeURIComponent(providerId)}/toggle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { errorMessage?: string };
    throw new Error(err.errorMessage ?? `Failed to update provider (${res.status})`);
  }
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}

export async function resetProviderBreaker(providerId: string): Promise<GatewayStatusResponse> {
  const res = await fetch(`/api/providers/${encodeURIComponent(providerId)}/reset-breaker`, {
    method: "POST",
  });
  if (!res.ok) {
    throw new Error(`Failed to reset breaker (${res.status})`);
  }
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}

export async function resetClientLimits(clientKey: string): Promise<GatewayStatusResponse> {
  const res = await fetch("/api/limits/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientKey }),
  });
  if (!res.ok) {
    throw new Error(`Failed to reset limits (${res.status})`);
  }
  const data = (await res.json()) as { status: GatewayStatusResponse };
  return data.status;
}
