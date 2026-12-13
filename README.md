# FailoverBench

FailoverBench is an LLM gateway and reliability benchmark built to measure how much timeouts, exponential-backoff retries, circuit breakers, and capability-aware fallback improve request reliability under upstream failures.

## Why This Project Exists

Calling a single LLM endpoint directly works fine until an upstream returns HTTP 429 rate limits, HTTP 500 errors, malformed JSON, or slow tail responses. Naive retry loops can make incidents worse by hammering a struggling model and inflating p95 latency. FailoverBench puts a small, readable reliability layer in front of model providers and pairs it with a seeded fault injector so you can run reproducible Failover OFF vs. Failover ON experiments and inspect real measured deltas.

## How It Works

Every request sent to `POST /api/gateway/complete` goes through the same pipeline:

1. **Guardrails & Limits**: Verifies the server-side access token, prompt character limits, and a per-key token bucket rate limiter + cumulative usage cap.
2. **Capability Filtering**: Checks which enabled providers support the request's needs (`plain_text`, `json_output`, or `long_context`) and prompt size. If none qualify, the gateway returns HTTP `422` immediately instead of silently degrading output.
3. **Circuit Breaker Check**: Each provider has a `closed` / `open` / `half_open` breaker. Once consecutive failures hit the threshold, the breaker opens and routes requests directly to the next capable fallback until the cooldown window allows a single probe.
4. **Timeout, Backoff Retries & Fallback**: Each attempt runs under a strict timeout budget. Eligible transient failures (`TIMEOUT`, `RATE_LIMIT_429`, `SERVER_ERROR_500`, `MALFORMED_RESPONSE`) retry with bounded exponential backoff and full jitter before falling over to the next capable provider.
5. **Trace & Cost Estimation**: Every attempt, backoff wait, error code, latency, and estimated token cost is recorded and returned with the answer.

## Providers

All models, capabilities, and estimated USD-per-1M-token rates live in one editable file: `server/config/providers.ts`.

- **Live Gemini (Server-Side Only)**:
  - `gemini-4-hydrogen` (Primary, free tier available)
  - `gemini-3.5-flash-lite` (Fallback, free tier available)
  - `gemini-4-neon` (Optional, disabled by default because it requires a paid API key)
  - `gemini-4-carbon` is omitted because it is paid-only.
- **Simulated Providers** (explicitly labelled **Simulated** everywhere in the UI and reports):
  - `Sim Primary (Simulated)` — full capabilities (`plain_text`, `json_output`, `long_context`)
  - `Sim Fallback (Simulated)` — full capabilities, lower estimated cost
  - `Sim Text-Only (Simulated)` — `plain_text` only, included to test capability-aware filtering

## Secrets & Environment Variables

Copy `.env.example` to `.env` locally (or configure secrets in your hosting environment). Never put API keys or access codes in browser code or commit `.env`.

- `GEMINI_API_KEY`: Used strictly on the server for live Gemini requests.
- `FAILOVERBENCH_ACCESS_CODE`: Server-side passcode required to unlock gateway execution, fault settings, pricing edits, and benchmark runs. If unset during local preview, the UI lets you claim a temporary in-memory preview code until the environment secret is configured.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Running a Benchmark & Saving Results

1. Unlock the session from the top header bar using your access code.
2. Open **Fault Injector** to choose a scenario preset (such as *Primary Outage*, *Rate-Limit Spike 429*, *Tail-Latency & Timeout Storm*, or *Malformed JSON Degradation*) or dial in custom rates per simulated provider.
3. Open **Benchmark Runner**, choose the request count `N` (hard-capped at 200 per pass for simulated runs) and a **Random Seed** so results can be repeated, then run **Simulated Benchmark**.
4. Compare Failover OFF vs. Failover ON on the **Dashboard** and click **Download .md Report** (or **Copy Markdown**).
5. Save exported Markdown reports into a `reports/` folder in your repository (for example `reports/primary-outage-seed42.md`) so your portfolio includes real measured runs rather than hand-typed numbers.
6. Use the separate **Live Gemini Verification Test** (hard-capped at 5 requests) to verify end-to-end live model routing without exhausting free-tier quota.

## Honest Limitations

- **No streaming**: Responses are buffered completely before returning so retries and fallbacks never duplicate or corrupt mid-stream output.
- **In-memory state**: Circuit breakers, token buckets, usage caps, request logs, and run history live in server memory and reset whenever the server restarts.
- **Simulated vs. real data**: Main ON vs. OFF benchmarks use simulated providers to isolate gateway behavior safely; simulated numbers are always labelled as simulated and never presented as real Gemini performance.
- **Estimated costs**: Dollar amounts come from the editable price table and rough token counts when API usage metadata is unavailable. They are estimates, not billing records.
