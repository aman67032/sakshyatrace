import { NextResponse } from "next/server";
import { getSeedFileById } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params;
  const match = getSeedFileById(fileId);
  if (!match) {
    return NextResponse.json(
      { detail: `Evidence file ${fileId} not found.` },
      { status: 404 }
    );
  }
  const dest = new URL(`/case_data/${encodeURIComponent(match.original_name)}`, req.url);
  return NextResponse.redirect(dest, 307);
}
