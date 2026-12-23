import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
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
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  try {
    const { findingId } = await context.params;
    const exists = await findingExists(auth.workspaceId, auth.caseId, findingId);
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
    const cleanNote = (body.note ?? "").slice(0, 500);
    if (reviewerId.includes("|") || cleanNote.includes("|") || findingId.includes("|")) {
      return NextResponse.json(
        { detail: "Pipe character '|' is reserved in the SHA-256 hash-chain ledger." },
        { status: 400 }
      );
    }
    if (!body.action || !VALID_REVIEW_ACTIONS.has(body.action as ReviewDecision["action"])) {
      return NextResponse.json({ detail: "Invalid review action." }, { status: 400 });
    }

    const result = await recordReviewDecision(
      auth.workspaceId,
      auth.caseId,
      findingId,
      reviewerId,
      body.action as ReviewDecision["action"],
      cleanNote
    );
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to save review decision." },
      { status: 500 }
    );
  }
}
