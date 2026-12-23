import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  newSandboxWorkspaceId,
  sanitizeCaseId,
  SESSION_COOKIE_NAME,
  signWorkspaceSession,
} from "@/lib/auth";
import { purgeExpiredSandboxes } from "@/lib/neon";

export const dynamic = "force-dynamic";

const FAILED_AUTH_ATTEMPTS = new Map<string, { count: number; resetAt: number }>();
const MAX_AUTH_FAILURES = 10;
const AUTH_WINDOW_MS = 15 * 60_000;

function getClientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "local";
}

function isRateLimited(clientKey: string): boolean {
  const entry = FAILED_AUTH_ATTEMPTS.get(clientKey);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    FAILED_AUTH_ATTEMPTS.delete(clientKey);
    return false;
  }
  return entry.count >= MAX_AUTH_FAILURES;
}

function recordAuthFailure(clientKey: string): void {
  const now = Date.now();
  const entry = FAILED_AUTH_ATTEMPTS.get(clientKey);
  if (!entry || now > entry.resetAt) {
    FAILED_AUTH_ATTEMPTS.set(clientKey, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function POST(req: Request) {
  try {
    const clientKey = getClientKey(req);
    const body = (await req.json()) as {
      mode?: "investigator" | "sandbox";
      token?: string;
      caseId?: string;
    };

    if (body.mode === "investigator") {
      if (isRateLimited(clientKey)) {
        return NextResponse.json(
          { detail: "Too many invalid investigator key attempts. Try again in 15 minutes." },
          { status: 429 }
        );
      }
      const configured = process.env.SAKSHYA_INVESTIGATOR_TOKEN?.trim();
      if (!configured) {
        return NextResponse.json(
          {
            detail:
              "SAKSHYA_INVESTIGATOR_TOKEN is not configured on this deployment. Use Isolated Demo Sandbox or configure the token in Vercel env.",
          },
          { status: 503 }
        );
      }
      const presented = (body.token ?? "").trim();
      if (!presented || !safeEqual(presented, configured)) {
        recordAuthFailure(clientKey);
        return NextResponse.json({ detail: "Invalid investigator access key." }, { status: 401 });
      }
      FAILED_AUTH_ATTEMPTS.delete(clientKey);
      const caseId = sanitizeCaseId(body.caseId ?? "CASE-SYN-001");
      const token = signWorkspaceSession({
        workspaceId: `case:${caseId}`,
        caseId,
        role: "INVESTIGATOR",
      });
      const res = NextResponse.json({ status: "ok", case_id: caseId, role: "INVESTIGATOR" });
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 8 * 3600,
      });
      return res;
    }

    if (process.env.SAKSHYA_ALLOW_DEMO_SANDBOX === "false") {
      return NextResponse.json(
        { detail: "Demo sandbox is disabled on this deployment." },
        { status: 403 }
      );
    }

    await purgeExpiredSandboxes(24);
    const caseId = "CASE-SYN-001";
    const token = signWorkspaceSession({
      workspaceId: newSandboxWorkspaceId(),
      caseId,
      role: "DEMO_SANDBOX",
    });
    const res = NextResponse.json({ status: "ok", case_id: caseId, role: "DEMO_SANDBOX" });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 8 * 3600,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to create session." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ status: "signed_out" });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
