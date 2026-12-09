import { NextResponse } from "next/server";
import { resetCaseInDb } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const payload = await resetCaseInDb();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Re-analysis reset failed." },
      { status: 500 }
    );
  }
}
