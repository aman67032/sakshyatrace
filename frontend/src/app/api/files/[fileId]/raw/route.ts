import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { fetchUploadedRawFile, getSeedFileById } from "@/lib/neon";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".txt": "text/plain; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".eml": "message/rfc822",
  ".json": "application/json; charset=utf-8",
  ".jsonl": "application/x-ndjson; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".zip": "application/zip",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

function mimeForName(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  return MIME_BY_EXT[name.slice(dot).toLowerCase()] ?? "application/octet-stream";
}

export async function GET(
  req: Request,
  context: { params: Promise<{ fileId: string }> }
) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  const { fileId } = await context.params;
  const match = auth.caseId === "CASE-SYN-001" ? getSeedFileById(fileId) : undefined;
  if (match) {
    const dest = new URL(`/case_data/${encodeURIComponent(match.original_name)}`, req.url);
    return NextResponse.redirect(dest, 307);
  }

  const uploaded = await fetchUploadedRawFile(auth.workspaceId, fileId);
  if (uploaded) {
    return new NextResponse(new Uint8Array(uploaded.raw_bytes), {
      status: 200,
      headers: {
        "Content-Type": mimeForName(uploaded.original_name),
        "Content-Disposition": `inline; filename="${uploaded.original_name.replace(/"/g, "_")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return NextResponse.json(
    { detail: `Evidence file ${fileId} not found in workspace.` },
    { status: 404 }
  );
}
