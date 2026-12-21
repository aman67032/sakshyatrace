import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { composeCasePayload } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  try {
    const payload = await composeCasePayload(auth.workspaceId, auth.caseId);
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to load case data." },
      { status: 500 }
    );
  }
}
