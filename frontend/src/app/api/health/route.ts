import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/neon";

export const dynamic = "force-dynamic";

async function probePythonCapabilities(): Promise<{
  python_backend_connected: boolean;
  python_api_url: string | null;
  asr_available: boolean;
  ocr_available: boolean;
}> {
  const pyUrl = process.env.PYTHON_API_URL?.trim().replace(/\/$/, "");
  if (!pyUrl) {
    return {
      python_backend_connected: false,
      python_api_url: null,
      asr_available: false,
      ocr_available: false,
    };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${pyUrl}/api/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return {
        python_backend_connected: false,
        python_api_url: null,
        asr_available: false,
        ocr_available: false,
      };
    }
    const data = (await res.json()) as {
      asr_available?: boolean;
      ocr_available?: boolean;
    };
    return {
      python_backend_connected: true,
      python_api_url: pyUrl,
      asr_available: data.asr_available === true,
      ocr_available: data.ocr_available === true,
    };
  } catch {
    return {
      python_backend_connected: false,
      python_api_url: null,
      asr_available: false,
      ocr_available: false,
    };
  }
}

export async function GET() {
  try {
    await ensureSchema();
    const py = await probePythonCapabilities();
    return NextResponse.json({
      status: "ok",
      engine_mode: py.python_backend_connected
        ? "VERCEL_NEON_HYBRID_PYTHON_FSL"
        : "VERCEL_NEON_SERVERLESS",
      auth_required: true,
      database: "neon-postgres",
      ...py,
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        detail: err instanceof Error ? err.message : "Database health check failed.",
      },
      { status: 500 }
    );
  }
}
