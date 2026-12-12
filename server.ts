import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import type { GatewayRequestInput, RequestCapability, RoutingMode } from "./shared/types.ts";
import { GatewayEngine } from "./server/gateway/engine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_CAPABILITIES = new Set<RequestCapability>([
  "plain_text",
  "json_output",
  "long_context",
]);
const VALID_MODES = new Set<RoutingMode>(["simulated", "live"]);

async function startServer() {
  const app = express();
  const gateway = new GatewayEngine();

  app.use(express.json({ limit: "128kb" }));

  // Basic health endpoint
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Live gateway status: providers, breakers, rate limits, recent logs
  app.get("/api/gateway/status", (_req, res) => {
    res.json(gateway.getStatus());
  });

  // Core gateway completion endpoint
  app.post("/api/gateway/complete", async (req, res) => {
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
      const seed = typeof body.seed === "number" ? body.seed : undefined;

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

      const { httpStatus, result } = await gateway.execute(input);
      res.status(httpStatus).json(result);
    } catch (error) {
      res.status(500).json({
        errorCode: "UNKNOWN_ERROR",
        errorMessage: error instanceof Error ? error.message : "Unexpected gateway server error.",
      });
    }
  });

  // Toggle provider enabled state (in memory) to test capability checks & fallback chains
  app.post("/api/providers/:id/toggle", (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const updated = gateway.toggleProvider(req.params.id, enabled);
    if (!updated) {
      res.status(404).json({ errorMessage: `Unknown provider "${req.params.id}".` });
      return;
    }
    res.json({ provider: updated, status: gateway.getStatus() });
  });

  // Reset a provider's circuit breaker back to closed
  app.post("/api/providers/:id/reset-breaker", (req, res) => {
    const ok = gateway.resetBreaker(req.params.id);
    if (!ok) {
      res.status(404).json({ errorMessage: `Unknown provider "${req.params.id}".` });
      return;
    }
    res.json({ ok: true, status: gateway.getStatus() });
  });

  // Reset an in-memory client key's token bucket and usage cap
  app.post("/api/limits/reset", (req, res) => {
    const clientKey = typeof req.body?.clientKey === "string" ? req.body.clientKey.trim() : "demo-key";
    gateway.resetRateLimit(clientKey || "demo-key");
    res.json({ ok: true, status: gateway.getStatus() });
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
