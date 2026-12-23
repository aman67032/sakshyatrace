import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import {
  newSandboxWorkspaceId,
  sanitizeCaseId,
  SESSION_COOKIE_NAME,
  signWorkspaceSession,
} from "@/lib/auth";
import { createCaseVault, purgeExpiredSandboxes, verifyCaseVault } from "@/lib/neon";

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
      mode?: "investigator" | "create_case" | "unlock_case" | "story_sandbox" | "sandbox";
      token?: string;
      passcode?: string;
      caseId?: string;
      title?: string;
      reviewerId?: string;
    };

    if (body.mode === "create_case") {
      const rawCaseId = (body.caseId ?? "").trim();
      if (rawCaseId.length < 3) {
        return NextResponse.json(
          { detail: "Case ID must be at least 3 characters (e.g., FIR-2026-01)." },
          { status: 400 }
        );
      }
      const passcode = (body.passcode ?? body.token ?? "").trim();
      if (passcode.length < 4) {
        return NextResponse.json(
          { detail: "Case passcode must be at least 4 characters." },
          { status: 400 }
        );
      }
      const caseId = sanitizeCaseId(rawCaseId);
      if (caseId === "CASE-SYN-001") {
        return NextResponse.json(
          { detail: "CASE-SYN-001 is reserved for the pre-loaded demo. Choose a custom Case ID." },
          { status: 400 }
        );
      }
      const created = await createCaseVault(
        caseId,
        passcode,
        (body.title ?? "").trim(),
        (body.reviewerId ?? "IO_ANALYST_01").trim()
      );
      const token = signWorkspaceSession({
        workspaceId: created.workspace_id,
        caseId: created.case_id,
        role: "INVESTIGATOR",
      });
      const res = NextResponse.json({
        status: "ok",
        case_id: created.case_id,
        title: created.title,
        role: "INVESTIGATOR",
      });
      res.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 8 * 3600,
      });
      return res;
    }

    if (body.mode === "investigator" || body.mode === "unlock_case") {
      if (isRateLimited(clientKey)) {
        return NextResponse.json(
          { detail: "Too many invalid passcode attempts. Try again in 15 minutes." },
          { status: 429 }
        );
      }
      const caseId = sanitizeCaseId(body.caseId ?? "CASE-SYN-001");
      const presented = (body.passcode ?? body.token ?? "").trim();
      if (!presented) {
        return NextResponse.json({ detail: "Enter the case passcode or investigator access key." }, { status: 400 });
      }

      const matchedCase = await verifyCaseVault(caseId, presented);
      if (matchedCase) {
        FAILED_AUTH_ATTEMPTS.delete(clientKey);
        const token = signWorkspaceSession({
          workspaceId: matchedCase.workspace_id,
          caseId: matchedCase.case_id,
          role: "INVESTIGATOR",
        });
        const res = NextResponse.json({
          status: "ok",
          case_id: matchedCase.case_id,
          title: matchedCase.title,
          role: "INVESTIGATOR",
        });
        res.cookies.set(SESSION_COOKIE_NAME, token, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 8 * 3600,
        });
        return res;
      }

      const configured = process.env.SAKSHYA_INVESTIGATOR_TOKEN?.trim();
      if (configured && safeEqual(presented, configured)) {
        FAILED_AUTH_ATTEMPTS.delete(clientKey);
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

      recordAuthFailure(clientKey);
      return NextResponse.json(
        { detail: `Invalid passcode for Case ID "${caseId}". Create a new case vault if it does not exist yet.` },
        { status: 401 }
      );
    }

    if (process.env.SAKSHYA_ALLOW_DEMO_SANDBOX === "false") {
      return NextResponse.json(
        { detail: "Demo sandbox is disabled on this deployment." },
        { status: 403 }
      );
    }

    await purgeExpiredSandboxes(24);
    const caseId =
      body.mode === "story_sandbox"
        ? sanitizeCaseId(body.caseId?.trim() || "CASE-STORY-001")
        : "CASE-SYN-001";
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
