import { NextResponse } from "next/server";
import { ensureSchema, fetchReviews, verifyAuditChain } from "@/lib/neon";
import caseSeed from "@/data/case_seed.json";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSchema();
    const reviews = await fetchReviews();
    return NextResponse.json({
      status: "ok",
      engine_mode: "VERCEL_NEON_SERVERLESS",
      case_id: caseSeed.case_id,
      database: "neon-postgres",
      audit_chain_valid: verifyAuditChain(reviews),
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
