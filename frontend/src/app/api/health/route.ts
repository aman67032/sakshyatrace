import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json({
      status: "ok",
      engine_mode: "VERCEL_NEON_SERVERLESS",
      auth_required: true,
      database: "neon-postgres",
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
