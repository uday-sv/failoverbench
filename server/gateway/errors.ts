import type { GatewayErrorCode } from "../../shared/types.ts";

/**
 * Structured error used inside the gateway so retry and fallback logic can
 * make explicit decisions instead of parsing raw error strings.
 */
export class ProviderError extends Error {
  public readonly code: GatewayErrorCode;
  public readonly httpStatus: number;
  public readonly retryable: boolean;

  constructor(params: {
    code: GatewayErrorCode;
    message: string;
    httpStatus: number;
    retryable: boolean;
  }) {
    super(params.message);
    this.name = "ProviderError";
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.retryable = params.retryable;
  }
}

/**
 * Classifies unknown upstream errors (for example from the Gemini SDK or
 * network layer) into a predictable gateway error code and retry eligibility.
 */
export function classifyUpstreamError(error: unknown): ProviderError {
  if (error instanceof ProviderError) {
    return error;
  }

  const errObj = error as { status?: number; code?: string | number; message?: string } | null;
  const rawMessage = errObj?.message ?? String(error);
  const lower = rawMessage.toLowerCase();
  const status = typeof errObj?.status === "number" ? errObj.status : undefined;

  if (lower.includes("abort") || lower.includes("timeout") || lower.includes("timed out")) {
    return new ProviderError({
      code: "TIMEOUT",
      message: "Upstream provider exceeded the per-request timeout budget.",
      httpStatus: 504,
      retryable: true,
    });
  }

  if (status === 429 || lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
    return new ProviderError({
      code: "RATE_LIMIT_429",
      message: "Upstream provider returned rate limit (429).",
      httpStatus: 429,
      retryable: true,
    });
  }

  if (status === 401 || status === 403 || lower.includes("api_key_invalid") || lower.includes("permission_denied")) {
    return new ProviderError({
      code: "AUTH_ERROR",
      message: "Provider authentication failed. Check the server-side GEMINI_API_KEY in Settings > Secrets.",
      httpStatus: 403,
      retryable: false,
    });
  }

  if (status === 400 || status === 404 || lower.includes("invalid_argument") || lower.includes("not_found")) {
    return new ProviderError({
      code: "INVALID_REQUEST",
      message: `Provider rejected the request (${status ?? 400}): ${sanitizeErrorMessage(rawMessage)}`,
      httpStatus: status ?? 400,
      retryable: false,
    });
  }

  if ((status !== undefined && status >= 500) || lower.includes("500") || lower.includes("503") || lower.includes("unavailable")) {
    return new ProviderError({
      code: "SERVER_ERROR_500",
      message: `Upstream provider returned server error (${status ?? 500}).`,
      httpStatus: status ?? 502,
      retryable: true,
    });
  }

  return new ProviderError({
    code: "UNKNOWN_ERROR",
    message: sanitizeErrorMessage(rawMessage),
    httpStatus: 502,
    retryable: true,
  });
}

/**
 * Strips potential secret-looking substrings so upstream error messages never
 * leak keys into logs or client responses.
 */
export function sanitizeErrorMessage(message: string): string {
  return message
    .replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[0-9A-Za-z\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .slice(0, 280);
}
