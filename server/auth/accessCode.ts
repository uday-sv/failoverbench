import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import type { AuthStatusResponse } from "../../shared/types.ts";

interface SessionRecord {
  createdAtMs: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Server-side access code gatekeeper.
 *
 * Security design:
 * - When FAILOVERBENCH_ACCESS_CODE is set in Settings > Secrets (process.env),
 *   it is verified using SHA-256 + timingSafeEqual and always takes precedence.
 * - When FAILOVERBENCH_ACCESS_CODE is unset in local preview, a one-time
 *   in-memory setup route lets the user claim a temporary preview code (hashed
 *   with scrypt) so the app remains usable before secrets are configured.
 * - Unlocking issues an opaque random Bearer token stored only in server memory
 *   and React state (never localStorage or sessionStorage).
 */
export class AccessCodeGuard {
  private claimedHash: { salt: Buffer; key: Buffer } | null = null;
  private readonly sessions = new Map<string, SessionRecord>();

  private getEnvCode(): string {
    return process.env.FAILOVERBENCH_ACCESS_CODE?.trim() ?? "";
  }

  public getMode(): AuthStatusResponse["mode"] {
    if (this.getEnvCode().length > 0) return "env_configured";
    if (this.claimedHash !== null) return "preview_claimed";
    return "preview_unclaimed";
  }

  public getStatus(bearerToken?: string): AuthStatusResponse {
    const mode = this.getMode();
    const unlocked = bearerToken ? this.verifySession(bearerToken) : false;

    const note =
      mode === "env_configured"
        ? "Protected by server-side FAILOVERBENCH_ACCESS_CODE secret."
        : mode === "preview_claimed"
          ? "Using temporary in-memory preview code (resets on restart). Set FAILOVERBENCH_ACCESS_CODE in Settings > Secrets for deployment."
          : "FAILOVERBENCH_ACCESS_CODE is not set yet. Set a temporary preview access code below or add FAILOVERBENCH_ACCESS_CODE in Settings > Secrets.";

    return { mode, unlocked, note };
  }

  public claimPreviewCode(code: string): { ok: true; token: string } | { ok: false; message: string } {
    if (this.getEnvCode().length > 0) {
      return {
        ok: false,
        message: "FAILOVERBENCH_ACCESS_CODE is already configured on the server. Unlock with that code instead.",
      };
    }
    if (this.claimedHash !== null) {
      return {
        ok: false,
        message: "Preview access code has already been set for this server session.",
      };
    }

    const trimmed = code.trim();
    if (trimmed.length < 4 || trimmed.length > 64) {
      return {
        ok: false,
        message: "Access code must be between 4 and 64 characters.",
      };
    }

    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(trimmed, salt, 32);
    this.claimedHash = { salt, key };

    return { ok: true, token: this.issueSession() };
  }

  public unlock(code: string): { ok: true; token: string } | { ok: false; message: string } {
    const candidate = code.trim();
    if (!candidate) {
      return { ok: false, message: "Enter an access code to unlock." };
    }

    const envCode = this.getEnvCode();
    if (envCode.length > 0) {
      const a = crypto.createHash("sha256").update(candidate).digest();
      const b = crypto.createHash("sha256").update(envCode).digest();
      if (!crypto.timingSafeEqual(a, b)) {
        return { ok: false, message: "Invalid access code." };
      }
      return { ok: true, token: this.issueSession() };
    }

    if (!this.claimedHash) {
      return {
        ok: false,
        message: "No access code is set yet. Create a preview access code first.",
      };
    }

    const derived = crypto.scryptSync(candidate, this.claimedHash.salt, 32);
    if (!crypto.timingSafeEqual(derived, this.claimedHash.key)) {
      return { ok: false, message: "Invalid access code." };
    }

    return { ok: true, token: this.issueSession() };
  }

  public revokeSession(token?: string): void {
    if (token) {
      this.sessions.delete(token);
    }
  }

  public verifySession(token: string): boolean {
    const rec = this.sessions.get(token);
    if (!rec) return false;
    if (Date.now() - rec.createdAtMs > SESSION_TTL_MS) {
      this.sessions.delete(token);
      return false;
    }
    return true;
  }

  private issueSession(): string {
    // Keep session map bounded in memory.
    if (this.sessions.size > 100) {
      const now = Date.now();
      for (const [key, val] of this.sessions.entries()) {
        if (now - val.createdAtMs > SESSION_TTL_MS) {
          this.sessions.delete(key);
        }
      }
    }
    const token = crypto.randomBytes(32).toString("hex");
    this.sessions.set(token, { createdAtMs: Date.now() });
    return token;
  }

  public extractBearerToken(req: Request): string | undefined {
    const header = req.header("authorization") ?? "";
    if (!header.toLowerCase().startsWith("bearer ")) return undefined;
    const token = header.slice(7).trim();
    return token.length > 0 ? token : undefined;
  }

  public requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const token = this.extractBearerToken(req);
    if (!token || !this.verifySession(token)) {
      res.status(401).json({
        errorCode: "AUTH_REQUIRED",
        errorMessage: "Access code required. Unlock FailoverBench in the header to run gateway or benchmark actions.",
      });
      return;
    }
    next();
  };
}
