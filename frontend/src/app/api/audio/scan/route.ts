import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MAX_PROXY_BYTES = 25 * 1024 * 1024;

export async function POST(req: Request) {
  const pyUrl =
    process.env.PYTHON_API_URL?.trim().replace(/\/$/, "") ||
    (process.env.USE_LOCAL_PYTHON_API === "true" ? "http://127.0.0.1:8000" : "");

  if (!pyUrl) {
    return NextResponse.json(
      { detail: "Python Whisper API is not configured on this deployment." },
      { status: 503 }
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ detail: "Missing uploaded media file." }, { status: 400 });
    }
    if (file.size > MAX_PROXY_BYTES) {
      return NextResponse.json({ detail: "Media exceeds 25 MB upload limit." }, { status: 413 });
    }

    const forwardForm = new FormData();
    forwardForm.append("file", file, file.name);

    const headers: Record<string, string> = {};
    const token = process.env.SAKSHYA_INVESTIGATOR_TOKEN?.trim();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const upstream = await fetch(`${pyUrl}/api/audio/scan`, {
      method: "POST",
      headers,
      body: forwardForm,
    });
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
    });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Audio speech scan proxy failed." },
      { status: 502 }
    );
  }
}
