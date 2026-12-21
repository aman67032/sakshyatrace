import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { getSeedFileById } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  const { fileId } = await context.params;
  const match = auth.caseId === "CASE-SYN-001" ? getSeedFileById(fileId) : undefined;
  if (!match) {
    return NextResponse.json(
      { detail: `Evidence file ${fileId} not found in workspace.` },
      { status: 404 }
    );
  }
  const dest = new URL(`/case_data/${encodeURIComponent(match.original_name)}`, req.url);
  return NextResponse.redirect(dest, 307);
}
