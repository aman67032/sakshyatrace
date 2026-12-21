import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { saveUploadedArtifact } from "@/lib/neon";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = Math.floor(4.5 * 1024 * 1024);

export async function POST(req: Request) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  try {
    const ct = req.headers.get("content-type") ?? "";
    if (ct.includes("application/json")) {
      return NextResponse.json(
        {
          detail:
            "Client-supplied JSON manifests are disabled for server integrity. Upload raw multipart/form-data bytes.",
        },
        { status: 415 }
      );
    }

    const form = await req.formData();
    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ detail: "Missing uploaded file." }, { status: 400 });
    }
    if (!file.name) {
      return NextResponse.json({ detail: "Missing filename." }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          detail:
            "Uploaded file exceeds 4.5 MB Vercel serverless limit. Use Zero-PII Local Mode or Air-Gapped Python FSL.",
        },
        { status: 413 }
      );
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const payload = await saveUploadedArtifact(auth.workspaceId, auth.caseId, file.name, bytes);
    return NextResponse.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Upload failed.";
    const status = msg.startsWith("Unsupported") ? 400 : 500;
    return NextResponse.json({ detail: msg }, { status });
  }
}
