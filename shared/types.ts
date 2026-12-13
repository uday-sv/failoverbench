export type RequestCapability = "plain_text" | "json_output" | "long_context";

export type BenchmarkCapabilityMode = RequestCapability | "mixed";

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
  | "AUTH_REQUIRED"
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

export interface ProviderFaultProfile {
  providerId: string;
  providerLabel: string;
  baseLatencyMs: number;
  jitterMs: number;
  slowLatencyMs: number;
  timeoutRate: number;
  rateLimit429Rate: number;
  serverError500Rate: number;
  malformedRate: number;
  slowRate: number;
}

export interface FaultScenarioPreset {
  id: string;
  name: string;
  description: string;
  recommendedTimeoutMs: number;
  profiles: Record<string, Omit<ProviderFaultProfile, "providerId" | "providerLabel">>;
}

export interface FaultInjectorState {
  activeScenarioId: string;
  defaultSeed: number | null;
  profiles: ProviderFaultProfile[];
  presets: FaultScenarioPreset[];
}

export interface BenchmarkPassMetrics {
  failoverEnabled: boolean;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  successRatePct: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgLatencyMs: number;
  fallbackCount: number;
  fallbackRatePct: number;
  totalRetries: number;
  avgRetriesPerRequest: number;
  totalRetryOverheadMs: number;
  avgRetryOverheadMs: number;
  circuitBreakerTrips: number;
  totalEstimatedCostUsd: number;
  avgEstimatedCostUsd: number;
  costLabel: "Live estimate" | "Simulated estimate";
  errorBreakdown: Record<string, number>;
  finalBreakers: CircuitBreakerSnapshot[];
}

export interface BenchmarkRunRequest {
  requestCount: number;
  scenarioId: string;
  requirement: BenchmarkCapabilityMode;
  seed?: number;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface LiveBenchmarkRequest {
  requestCount: number;
  requirement: RequestCapability;
  failoverEnabled: boolean;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface BenchmarkRunResult {
  runId: string;
  createdAt: string;
  kind: "simulated_comparison" | "live_test";
  isSimulated: boolean;
  scenarioId: string;
  scenarioName: string;
  seed: number | null;
  requestCount: number;
  requirement: BenchmarkCapabilityMode;
  timeoutMs: number;
  maxRetries: number;
  durationMs: number;
  faultProfilesSnapshot: ProviderFaultProfile[];
  failoverOff: BenchmarkPassMetrics | null;
  failoverOn: BenchmarkPassMetrics | null;
  sampleTraces: GatewayTraceResult[];
}

export interface AuthStatusResponse {
  mode: "env_configured" | "preview_claimed" | "preview_unclaimed";
  unlocked: boolean;
  note: string;
}

export interface GatewayStatusResponse {
  stateNotice: string;
  serverStartedAt: string;
  geminiConfigured: boolean;
  limits: {
    maxSimulatedBenchmarkRequests: number;
    maxLiveBenchmarkRequests: number;
    maxPromptCharsStandard: number;
    maxPromptCharsLongContext: number;
  };
  providers: ProviderConfig[];
  breakers: CircuitBreakerSnapshot[];
  rateLimits: RateLimitSnapshot[];
  recentLogs: GatewayTraceResult[];
}
