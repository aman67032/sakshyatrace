import { NextResponse } from "next/server";
import {
  findingExists,
  recordReviewDecision,
  VALID_REVIEW_ACTIONS,
} from "@/lib/neon";
import type { ReviewDecision } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ findingId: string }> }
) {
  try {
    const { findingId } = await context.params;
    const exists = await findingExists(findingId);
    if (!exists) {
      return NextResponse.json(
        { detail: `Finding ${findingId} not found.` },
        { status: 404 }
      );
    }

    const body = (await req.json()) as {
      reviewer_id?: string;
      action?: string;
      note?: string;
    };
    const reviewerId = (body.reviewer_id ?? "").trim();
    if (reviewerId.length < 2 || reviewerId.length > 64) {
      return NextResponse.json(
        { detail: "reviewer_id must be between 2 and 64 characters." },
        { status: 400 }
      );
    }
    if (!body.action || !VALID_REVIEW_ACTIONS.has(body.action as ReviewDecision["action"])) {
      return NextResponse.json({ detail: "Invalid review action." }, { status: 400 });
    }

    const result = await recordReviewDecision(
      findingId,
      reviewerId,
      body.action as ReviewDecision["action"],
      (body.note ?? "").slice(0, 500)
    );
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to save review decision." },
      { status: 500 }
    );
  }
}
