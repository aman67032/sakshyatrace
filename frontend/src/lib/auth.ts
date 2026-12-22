import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "sakshya_session";

export interface WorkspaceAuth {
  workspaceId: string;
  caseId: string;
  role: "INVESTIGATOR" | "DEMO_SANDBOX";
  exp: number;
}

export function getSessionSecretSource(): "EXPLICIT_ENV" | "DERIVED_FROM_DATABASE_URL" | "MISSING" {
  if (process.env.SAKSHYA_SESSION_SECRET?.trim()) return "EXPLICIT_ENV";
  if (process.env.SAKSHYA_REQUIRE_EXPLICIT_SECRET?.trim() === "true") return "MISSING";
  if (process.env.DATABASE_URL?.trim()) return "DERIVED_FROM_DATABASE_URL";
  return "MISSING";
}

function getSigningSecret(): string | null {
  const explicit = process.env.SAKSHYA_SESSION_SECRET?.trim();
  if (explicit) return explicit;
  // Fail closed when explicitly enforced; otherwise keep backwards compatibility for
  // existing sandbox deployments that only configured DATABASE_URL.
  if (process.env.SAKSHYA_REQUIRE_EXPLICIT_SECRET?.trim() === "true") return null;
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) {
    return createHash("sha256").update(`sakshya-session-key:${dbUrl}`).digest("hex");
  }
  return null;
}

export function sanitizeCaseId(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 32);
  return cleaned.length >= 3 ? cleaned : "CASE-SYN-001";
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export function signWorkspaceSession(payload: Omit<WorkspaceAuth, "exp">, ttlHours = 8): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("Session signing secret is not configured.");
  }
  const full: WorkspaceAuth = {
    ...payload,
    exp: Date.now() + ttlHours * 3600_000,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyWorkspaceSession(token: string): WorkspaceAuth | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as WorkspaceAuth;
    if (!parsed.workspaceId || !parsed.caseId || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function authenticateRequest(req: Request): WorkspaceAuth | null {
  const authHeader = req.headers.get("authorization") ?? "";
  const configuredToken = process.env.SAKSHYA_INVESTIGATOR_TOKEN?.trim();
  if (configuredToken && authHeader.toLowerCase().startsWith("bearer ")) {
    const presented = authHeader.slice(7).trim();
    if (safeEqual(presented, configuredToken)) {
      const caseId = sanitizeCaseId(req.headers.get("x-case-id") ?? "CASE-SYN-001");
      return {
        workspaceId: `case:${caseId}`,
        caseId,
        role: "INVESTIGATOR",
        exp: Date.now() + 3600_000,
      };
    }
    return null;
  }

  const cookieToken = extractCookie(req, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return verifyWorkspaceSession(cookieToken);
  }
  return null;
}

export function requireWorkspaceAuth(
  req: Request
): { auth: WorkspaceAuth; error?: never } | { auth?: never; error: NextResponse } {
  const auth = authenticateRequest(req);
  if (!auth) {
    return {
      error: NextResponse.json(
        {
          detail:
            "Authentication required. Unlock an Investigator Case Vault or start an Isolated Demo Sandbox.",
        },
        { status: 401 }
      ),
    };
  }
  return { auth };
}

export function newSandboxWorkspaceId(): string {
  return `sandbox:${randomBytes(16).toString("hex")}`;
}
