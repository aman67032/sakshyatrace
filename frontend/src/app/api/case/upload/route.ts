import { NextResponse } from "next/server";
import { saveUploadedArtifact } from "@/lib/neon";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export async function POST(req: Request) {
  try {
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
        { detail: "Uploaded file exceeds 10 MB serverless preview limit." },
        { status: 400 }
      );
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const payload = await saveUploadedArtifact(file.name, bytes);
    return NextResponse.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Upload failed.";
    const status = msg.startsWith("Unsupported") ? 400 : 500;
    return NextResponse.json({ detail: msg }, { status });
  }
}
