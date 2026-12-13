import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import type {
  BenchmarkCapabilityMode,
  GatewayRequestInput,
  RequestCapability,
  RoutingMode,
} from "./shared/types.ts";
import { AccessCodeGuard } from "./server/auth/accessCode.ts";
import { buildMarkdownReport } from "./server/benchmark/report.ts";
import { BENCHMARK_HARD_CAPS, BenchmarkRunner } from "./server/benchmark/runner.ts";
import { FaultInjector } from "./server/faults/injector.ts";
import { GatewayEngine } from "./server/gateway/engine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_CAPABILITIES = new Set<RequestCapability>([
  "plain_text",
  "json_output",
  "long_context",
]);
const VALID_BENCHMARK_CAPABILITIES = new Set<BenchmarkCapabilityMode>([
  "plain_text",
  "json_output",
  "long_context",
  "mixed",
]);
const VALID_MODES = new Set<RoutingMode>(["simulated", "live"]);

async function startServer() {
  const app = express();
  const gateway = new GatewayEngine();
  const faultInjector = new FaultInjector(gateway.getProviders());
  const benchmarkRunner = new BenchmarkRunner(gateway, faultInjector);
  const accessGuard = new AccessCodeGuard();

  const limitsMeta = {
    maxSimulatedBenchmarkRequests: BENCHMARK_HARD_CAPS.maxSimulatedRequests,
    maxLiveBenchmarkRequests: BENCHMARK_HARD_CAPS.maxLiveRequests,
  };

  app.use(express.json({ limit: "128kb" }));

  // Basic health endpoint
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // --- Access Code Authentication ---
  app.get("/api/auth/status", (req, res) => {
    const token = accessGuard.extractBearerToken(req);
    res.json(accessGuard.getStatus(token));
  });

  app.post("/api/auth/setup", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const outcome = accessGuard.claimPreviewCode(code);
    if (!outcome.ok) {
      res.status(400).json({ errorCode: "AUTH_ERROR", errorMessage: outcome.message });
      return;
    }
    res.json({
      token: outcome.token,
      status: accessGuard.getStatus(outcome.token),
    });
  });

  app.post("/api/auth/unlock", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const outcome = accessGuard.unlock(code);
    if (!outcome.ok) {
      res.status(401).json({ errorCode: "AUTH_ERROR", errorMessage: outcome.message });
      return;
    }
    res.json({
      token: outcome.token,
      status: accessGuard.getStatus(outcome.token),
    });
  });

  app.post("/api/auth/lock", (req, res) => {
    const token = accessGuard.extractBearerToken(req);
    accessGuard.revokeSession(token);
    res.json({ ok: true, status: accessGuard.getStatus(undefined) });
  });

  // --- Read-Only Status & History Endpoints ---
  app.get("/api/gateway/status", (_req, res) => {
    res.json(gateway.getStatus(limitsMeta));
  });

  app.get("/api/faults/config", (_req, res) => {
    res.json(faultInjector.getState());
  });

  app.get("/api/benchmark/runs", (_req, res) => {
    res.json({ runs: benchmarkRunner.listRuns() });
  });

  app.get("/api/benchmark/:id/report.md", (req, res) => {
    const run = benchmarkRunner.getRun(req.params.id);
    if (!run) {
      res.status(404).json({ errorMessage: `Benchmark run "${req.params.id}" not found.` });
      return;
    }
    const markdown = buildMarkdownReport(run);
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="failoverbench-${run.runId}.md"`,
    );
    res.send(markdown);
  });

  // --- Protected Gateway Execution & Configuration Endpoints ---
  app.post("/api/gateway/complete", accessGuard.requireAuth, async (req, res) => {
    try {
      const body = req.body ?? {};
      const prompt = typeof body.prompt === "string" ? body.prompt : "";
      const requirement = VALID_CAPABILITIES.has(body.requirement)
        ? (body.requirement as RequestCapability)
        : "plain_text";
      const mode = VALID_MODES.has(body.mode)
        ? (body.mode as RoutingMode)
        : "simulated";
      const failoverEnabled = body.failoverEnabled !== false;
      const clientKey = typeof body.clientKey === "string" ? body.clientKey : "demo-key";
      const timeoutMs = typeof body.timeoutMs === "number" ? body.timeoutMs : undefined;
      const maxRetries = typeof body.maxRetries === "number" ? body.maxRetries : undefined;
      const preferredProviderId =
        typeof body.preferredProviderId === "string" ? body.preferredProviderId : undefined;
      const explicitSeed =
        typeof body.seed === "number" && Number.isFinite(body.seed) ? body.seed : undefined;
      const faultState = faultInjector.getState();
      const seed = explicitSeed ?? faultState.defaultSeed ?? undefined;

      const input: GatewayRequestInput = {
        prompt,
        requirement,
        mode,
        failoverEnabled,
        clientKey,
        timeoutMs,
        maxRetries,
        preferredProviderId,
        seed,
      };

      const { httpStatus, result } = await gateway.execute(input, {
        resolveSimulatedPlan: (providerId, rng) => faultInjector.resolvePlan(providerId, rng),
      });
      res.status(httpStatus).json(result);
    } catch (error) {
      res.status(500).json({
        errorCode: "UNKNOWN_ERROR",
        errorMessage: error instanceof Error ? error.message : "Unexpected gateway server error.",
      });
    }
  });

  app.put("/api/faults/config", accessGuard.requireAuth, (req, res) => {
    const body = req.body ?? {};
    const next = faultInjector.updateConfig({
      defaultSeed:
        body.defaultSeed === null
          ? null
          : typeof body.defaultSeed === "number"
            ? body.defaultSeed
            : undefined,
      profiles: Array.isArray(body.profiles) ? body.profiles : undefined,
    });
    res.json(next);
  });

  app.post("/api/faults/preset", accessGuard.requireAuth, (req, res) => {
    const presetId = typeof req.body?.presetId === "string" ? req.body.presetId : "";
    const applied = faultInjector.applyPreset(presetId);
    if (!applied) {
      res.status(404).json({ errorMessage: `Unknown scenario preset "${presetId}".` });
      return;
    }
    res.json(faultInjector.getState());
  });

  app.post("/api/benchmark/run", accessGuard.requireAuth, async (req, res) => {
    try {
      const body = req.body ?? {};
      const requestCount = Number(body.requestCount);
      if (
        !Number.isFinite(requestCount) ||
        requestCount < 1 ||
        requestCount > BENCHMARK_HARD_CAPS.maxSimulatedRequests
      ) {
        res.status(400).json({
          errorCode: "INVALID_REQUEST",
          errorMessage: `requestCount must be between 1 and ${BENCHMARK_HARD_CAPS.maxSimulatedRequests}.`,
        });
        return;
      }

      const scenarioId =
        typeof body.scenarioId === "string" && body.scenarioId.trim()
          ? body.scenarioId.trim()
          : "primary-outage";
      const requirement = VALID_BENCHMARK_CAPABILITIES.has(body.requirement)
        ? (body.requirement as BenchmarkCapabilityMode)
        : "plain_text";
      const seed =
        typeof body.seed === "number" && Number.isFinite(body.seed) ? body.seed : undefined;
      const timeoutMs =
        typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
          ? body.timeoutMs
          : undefined;
      const maxRetries =
        typeof body.maxRetries === "number" && Number.isFinite(body.maxRetries)
          ? body.maxRetries
          : undefined;

      const run = await benchmarkRunner.runSimulatedComparison({
        requestCount,
        scenarioId,
        requirement,
        seed,
        timeoutMs,
        maxRetries,
      });

      res.json({ run, status: gateway.getStatus(limitsMeta) });
    } catch (error) {
      res.status(400).json({
        errorCode: "INVALID_REQUEST",
        errorMessage: error instanceof Error ? error.message : "Failed to run simulated benchmark.",
      });
    }
  });

  app.post("/api/benchmark/live", accessGuard.requireAuth, async (req, res) => {
    try {
      const body = req.body ?? {};
      const requestCount = Number(body.requestCount);
      if (
        !Number.isFinite(requestCount) ||
        requestCount < 1 ||
        requestCount > BENCHMARK_HARD_CAPS.maxLiveRequests
      ) {
        res.status(400).json({
          errorCode: "INVALID_REQUEST",
          errorMessage: `Live Gemini test is hard-capped at ${BENCHMARK_HARD_CAPS.maxLiveRequests} requests per run.`,
        });
        return;
      }

      const requirement = VALID_CAPABILITIES.has(body.requirement)
        ? (body.requirement as RequestCapability)
        : "plain_text";
      const failoverEnabled = body.failoverEnabled !== false;
      const timeoutMs =
        typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
          ? body.timeoutMs
          : undefined;
      const maxRetries =
        typeof body.maxRetries === "number" && Number.isFinite(body.maxRetries)
          ? body.maxRetries
          : undefined;

      const run = await benchmarkRunner.runLiveGeminiTest({
        requestCount,
        requirement,
        failoverEnabled,
        timeoutMs,
        maxRetries,
      });

      res.json({ run, status: gateway.getStatus(limitsMeta) });
    } catch (error) {
      res.status(400).json({
        errorCode: "INVALID_REQUEST",
        errorMessage: error instanceof Error ? error.message : "Failed to run live Gemini test.",
      });
    }
  });

  app.put("/api/pricing", accessGuard.requireAuth, (req, res) => {
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : null;
    if (!updates) {
      res.status(400).json({ errorMessage: "Expected updates array." });
      return;
    }
    gateway.updatePricing(updates);
    res.json({ status: gateway.getStatus(limitsMeta) });
  });

  app.post("/api/providers/:id/toggle", accessGuard.requireAuth, (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const updated = gateway.toggleProvider(req.params.id, enabled);
    if (!updated) {
      res.status(404).json({ errorMessage: `Unknown provider "${req.params.id}".` });
      return;
    }
    res.json({ provider: updated, status: gateway.getStatus(limitsMeta) });
  });

  app.post("/api/providers/:id/reset-breaker", accessGuard.requireAuth, (req, res) => {
    const ok = gateway.resetBreaker(req.params.id);
    if (!ok) {
      res.status(404).json({ errorMessage: `Unknown provider "${req.params.id}".` });
      return;
    }
    res.json({ ok: true, status: gateway.getStatus(limitsMeta) });
  });

  app.post("/api/limits/reset", accessGuard.requireAuth, (req, res) => {
    const clientKey =
      typeof req.body?.clientKey === "string" ? req.body.clientKey.trim() : "demo-key";
    gateway.resetRateLimit(clientKey || "demo-key");
    res.json({ ok: true, status: gateway.getStatus(limitsMeta) });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`FailoverBench server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start FailoverBench server:", err);
  process.exit(1);
});
