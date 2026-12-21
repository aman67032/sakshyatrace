import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { resetCaseInDb } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  if (req.headers.get("x-confirm-reset") !== "true") {
    return NextResponse.json(
      { detail: "Destructive reset requires x-confirm-reset: true header." },
      { status: 400 }
    );
  }
  try {
    const payload = await resetCaseInDb(auth.workspaceId, auth.caseId);
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Re-analysis reset failed." },
      { status: 500 }
    );
  }
}
