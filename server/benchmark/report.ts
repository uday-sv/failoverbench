import type { BenchmarkPassMetrics, BenchmarkRunResult } from "../../shared/types.ts";

function formatDelta(onVal: number, offVal: number, unit: string, decimals = 1): string {
  const diff = onVal - offVal;
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff.toFixed(decimals)}${unit}`;
}

function renderPassSection(title: string, pass: BenchmarkPassMetrics): string {
  const errors =
    Object.keys(pass.errorBreakdown).length > 0
      ? Object.entries(pass.errorBreakdown)
          .map(([code, count]) => `- \`${code}\`: ${count}`)
          .join("\n")
      : "- None";

  return [
    `### ${title}`,
    `- Requests: ${pass.totalRequests} (${pass.successCount} succeeded, ${pass.failureCount} failed)`,
    `- Success Rate: **${pass.successRatePct.toFixed(1)}%**`,
    `- Latency: p50 **${pass.p50LatencyMs} ms**, p95 **${pass.p95LatencyMs} ms**, avg ${pass.avgLatencyMs} ms`,
    `- Fallback Used: ${pass.fallbackCount} requests (${pass.fallbackRatePct.toFixed(1)}%)`,
    `- Retries: ${pass.totalRetries} total (${pass.avgRetriesPerRequest.toFixed(2)} avg/req, ${pass.totalRetryOverheadMs} ms total backoff wait)`,
    `- Circuit Breaker Skips: ${pass.circuitBreakerTrips}`,
    `- Cost (${pass.costLabel}): $${pass.totalEstimatedCostUsd.toFixed(6)} total ($${pass.avgEstimatedCostUsd.toFixed(6)} avg/req)`,
    `- Error Breakdown:`,
    errors,
  ].join("\n");
}

/**
 * Exports a clean, reproducible Markdown benchmark report containing only
 * real measured run data and explicit simulated/estimate disclaimers.
 * Never includes API keys, access codes, or authorization headers.
 */
export function buildMarkdownReport(run: BenchmarkRunResult): string {
  const lines: string[] = [];

  lines.push(`# FailoverBench Report — ${run.scenarioName}`);
  lines.push("");
  lines.push(
    run.isSimulated
      ? "> **Simulated Benchmark Notice:** All providers, fault injections, latencies, and cost numbers in this report come from **simulated providers** and an editable estimate price table. They are **not** real Gemini model results."
      : "> **Live Gemini Test Notice:** Requests in this run called real Gemini API models on the server. Dollar figures remain **estimates** based on the editable price table, not official billing.",
  );
  lines.push("");

  lines.push("## Run Metadata");
  lines.push("");
  lines.push(`- **Run ID:** \`${run.runId}\``);
  lines.push(`- **Date (UTC):** ${run.createdAt}`);
  lines.push(`- **Mode:** ${run.isSimulated ? "Simulated Providers (ON vs. OFF)" : "Live Gemini API (Capped Test)"}`);
  lines.push(`- **Scenario:** ${run.scenarioName} (\`${run.scenarioId}\`)`);
  lines.push(`- **Random Seed:** ${run.seed !== null ? `\`${run.seed}\`` : "N/A (Live run)"}`);
  lines.push(`- **Requests per Pass:** ${run.requestCount}`);
  lines.push(`- **Capability Requirement:** \`${run.requirement}\``);
  lines.push(`- **Per-Attempt Timeout:** ${run.timeoutMs} ms`);
  lines.push(`- **Max Retries per Provider:** ${run.maxRetries}`);
  lines.push(`- **Total Wall-Clock Duration:** ${run.durationMs} ms`);
  lines.push("");

  if (run.failoverOff && run.failoverOn) {
    const off = run.failoverOff;
    const on = run.failoverOn;
    lines.push("## Measured Comparison (Failover OFF vs. Failover ON)");
    lines.push("");
    lines.push("| Metric | Failover OFF | Failover ON | Delta (ON - OFF) |");
    lines.push("| :--- | ---: | ---: | ---: |");
    lines.push(
      `| Success Rate | ${off.successRatePct.toFixed(1)}% | ${on.successRatePct.toFixed(1)}% | ${formatDelta(on.successRatePct, off.successRatePct, "%")} |`,
    );
    lines.push(
      `| p50 Latency | ${off.p50LatencyMs} ms | ${on.p50LatencyMs} ms | ${formatDelta(on.p50LatencyMs, off.p50LatencyMs, " ms", 0)} |`,
    );
    lines.push(
      `| p95 Latency | ${off.p95LatencyMs} ms | ${on.p95LatencyMs} ms | ${formatDelta(on.p95LatencyMs, off.p95LatencyMs, " ms", 0)} |`,
    );
    lines.push(
      `| Fallback Rate | ${off.fallbackRatePct.toFixed(1)}% | ${on.fallbackRatePct.toFixed(1)}% | ${formatDelta(on.fallbackRatePct, off.fallbackRatePct, "%")} |`,
    );
    lines.push(
      `| Total Retries | ${off.totalRetries} | ${on.totalRetries} | ${formatDelta(on.totalRetries, off.totalRetries, "", 0)} |`,
    );
    lines.push(
      `| Retry Backoff Overhead | ${off.totalRetryOverheadMs} ms | ${on.totalRetryOverheadMs} ms | ${formatDelta(on.totalRetryOverheadMs, off.totalRetryOverheadMs, " ms", 0)} |`,
    );
    lines.push(
      `| Circuit Breaker Skips | ${off.circuitBreakerTrips} | ${on.circuitBreakerTrips} | ${formatDelta(on.circuitBreakerTrips, off.circuitBreakerTrips, "", 0)} |`,
    );
    lines.push(
      `| Total Cost (${on.costLabel}) | $${off.totalEstimatedCostUsd.toFixed(6)} | $${on.totalEstimatedCostUsd.toFixed(6)} | ${formatDelta(on.totalEstimatedCostUsd, off.totalEstimatedCostUsd, " USD", 6)} |`,
    );
    lines.push("");
  }

  lines.push("## Pass Details");
  lines.push("");
  if (run.failoverOff) {
    lines.push(renderPassSection("Failover OFF (Single-Shot Primary)", run.failoverOff));
    lines.push("");
  }
  if (run.failoverOn) {
    lines.push(renderPassSection("Failover ON (Retries + Circuit Breaker + Fallback)", run.failoverOn));
    lines.push("");
  }

  if (run.faultProfilesSnapshot.length > 0) {
    lines.push("## Fault Injector Settings (Simulated Providers)");
    lines.push("");
    lines.push("| Provider | Base Latency | Slow Latency | Timeout % | 429 % | 500 % | Malformed % | Slow % |");
    lines.push("| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const p of run.faultProfilesSnapshot) {
      lines.push(
        `| ${p.providerLabel} | ${p.baseLatencyMs} ms | ${p.slowLatencyMs} ms | ${(p.timeoutRate * 100).toFixed(1)}% | ${(p.rateLimit429Rate * 100).toFixed(1)}% | ${(p.serverError500Rate * 100).toFixed(1)}% | ${(p.malformedRate * 100).toFixed(1)}% | ${(p.slowRate * 100).toFixed(1)}% |`,
      );
    }
    lines.push("");
  }

  lines.push("## Methodology & Limitations");
  lines.push("");
  lines.push("- State is stored in server memory and resets when the server restarts.");
  lines.push("- Token costs are estimates from the editable provider price table.");
  lines.push("- No streaming is used; each request waits for the full provider response so retries and fallbacks remain safe.");
  lines.push("");

  return lines.join("\n");
}
