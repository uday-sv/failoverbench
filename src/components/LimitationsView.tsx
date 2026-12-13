export function LimitationsView() {
  const sections = [
    {
      title: "1. No Response Streaming (and Why Mid-Stream Retries Are Unsafe)",
      body: "FailoverBench waits for the full provider response before returning it to the client. Streaming is intentionally left out of the core gateway: once partial tokens have already been flushed to a user over Server-Sent Events, retrying or switching to a fallback model mid-stream risks duplicated sentences, contradictory answers, or invalid half-written JSON. Safe streaming failover can only retry before the first byte arrives.",
    },
    {
      title: "2. Volatile In-Memory Server State",
      body: "Circuit breaker states, per-key token buckets, cumulative usage caps, request logs (capped at 500 entries), editable pricing adjustments, and benchmark run history all live in Node.js process memory. Whenever the server restarts or redeploys, every counter and log resets to defaults. In a multi-instance production deployment, rate limits and circuit breakers would need a shared store such as Redis or Firestore.",
    },
    {
      title: "3. Simulated Providers vs. Real Model Traffic",
      body: "The main ON vs. OFF benchmark runs against simulated providers with a seeded pseudo-random fault injector so you can repeat experiments cleanly without burning Gemini free-tier quota. Simulated latencies and injected 429/500/timeout distributions isolate gateway control-plane behavior—they do not measure actual Google Gemini uptime, real network congestion, or output quality. Every simulated provider, number, and report section is labelled explicitly.",
    },
    {
      title: "4. Estimated Costs (Not Official Billing)",
      body: "Every dollar number in the dashboard, request log, and Markdown report is an estimate computed from the editable USD-per-1M-token price table. Live Gemini calls use API usageMetadata token counts when present and fall back to a ~4 characters/token heuristic otherwise; simulated runs always use the character heuristic. Treat cost numbers as directional trade-off comparisons rather than invoices.",
    },
    {
      title: "5. Safety Caps & Access Scope",
      body: "Simulated benchmarks are hard-capped at 200 requests per pass, and live Gemini tests are hard-capped at 5 requests per run. Prompt payloads are bounded to 16,000 characters (standard) or 50,000 characters (long context). Gateway execution and configuration changes require the server-side access code (FAILOVERBENCH_ACCESS_CODE), while read-only dashboards remain viewable so reviewers can inspect results safely.",
    },
    {
      title: "6. Planned Optional Extensions (Out of Core Scope)",
      body: "Once the core benchmark workflow is verified, natural next iterations include persisting benchmark runs in Firestore, plotting latency and reliability trends across dates, and adding pre-first-token streaming support with clear mid-stream retry guards.",
    },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Limitations & Engineering Trade-Offs
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
          An honest accounting of what FailoverBench deliberately simplifies, what is simulated versus real, and where production hardening would go next.
        </p>
      </div>

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {sections.map((section) => (
          <article key={section.title} className="p-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {section.title}
            </h3>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {section.body}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
