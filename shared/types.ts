export type RequestCapability = "plain_text" | "json_output" | "long_context";

export type RoutingMode = "simulated" | "live";

export type CircuitState = "closed" | "open" | "half_open";

export type ProviderKind = "live" | "simulated";

export type ProviderRole = "primary" | "fallback" | "optional";

export type GatewayErrorCode =
  | "TIMEOUT"
  | "RATE_LIMIT_429"
  | "SERVER_ERROR_500"
  | "MALFORMED_RESPONSE"
  | "AUTH_ERROR"
  | "INVALID_REQUEST"
  | "CAPABILITY_UNSUPPORTED"
  | "CLIENT_RATE_LIMITED"
  | "USAGE_CAP_EXCEEDED"
  | "CIRCUIT_OPEN"
  | "PROVIDER_UNAVAILABLE"
  | "UNKNOWN_ERROR";

export interface PricingEstimate {
  inputPer1MUsd: number;
  outputPer1MUsd: number;
  isEstimate: true;
  isSimulated: boolean;
}

export interface ProviderConfig {
  id: string;
  displayName: string;
  modelId: string;
  kind: ProviderKind;
  role: ProviderRole;
  enabled: boolean;
  paidOnly: boolean;
  note: string;
  capabilities: RequestCapability[];
  maxContextChars: number;
  pricing: PricingEstimate;
}

export interface CircuitBreakerSnapshot {
  providerId: string;
  providerLabel: string;
  isSimulated: boolean;
  state: CircuitState;
  consecutiveFailures: number;
  failureThreshold: number;
  cooldownMs: number;
  openedAt: string | null;
  cooldownRemainingMs: number;
  lastFailureReason: string | null;
  lastTransitionAt: string;
}

export interface RateLimitSnapshot {
  clientKey: string;
  tokensRemaining: number;
  capacity: number;
  refillPerSecond: number;
  requestsUsed: number;
  usageCap: number;
}

export interface AttemptTrace {
  attemptNumber: number;
  providerId: string;
  providerLabel: string;
  isSimulated: boolean;
  status: "success" | "failed" | "skipped_circuit_open" | "skipped_capability";
  startedAt: string;
  durationMs: number;
  backoffBeforeMs: number;
  errorCode: GatewayErrorCode | null;
  errorMessage: string | null;
  httpStatus: number | null;
}

export interface GatewayRequestInput {
  prompt: string;
  requirement: RequestCapability;
  mode: RoutingMode;
  failoverEnabled: boolean;
  clientKey?: string;
  timeoutMs?: number;
  maxRetries?: number;
  preferredProviderId?: string;
  seed?: number;
}

export interface GatewayTraceResult {
  requestId: string;
  timestamp: string;
  mode: RoutingMode;
  isSimulated: boolean;
  requirement: RequestCapability;
  failoverEnabled: boolean;
  clientKey: string;
  promptPreview: string;
  promptChars: number;
  success: boolean;
  finalProviderId: string | null;
  finalProviderLabel: string | null;
  answerText: string | null;
  parsedJson: unknown | null;
  errorCode: GatewayErrorCode | null;
  errorMessage: string | null;
  providersTried: string[];
  retryCount: number;
  retryOverheadMs: number;
  fallbackUsed: boolean;
  totalLatencyMs: number;
  estimatedTokens: {
    input: number;
    output: number;
  };
  estimatedCostUsd: number;
  costLabel: "Live estimate" | "Simulated estimate";
  attempts: AttemptTrace[];
}

export interface GatewayStatusResponse {
  stateNotice: string;
  serverStartedAt: string;
  geminiConfigured: boolean;
  providers: ProviderConfig[];
  breakers: CircuitBreakerSnapshot[];
  rateLimits: RateLimitSnapshot[];
  recentLogs: GatewayTraceResult[];
}
