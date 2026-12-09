import { NextResponse } from "next/server";
import { composeCasePayload } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await composeCasePayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to load case data." },
      { status: 500 }
    );
  }
}
