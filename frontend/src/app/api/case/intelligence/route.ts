import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import {
  buildMediaConsistencyMatrix,
  computeBundleAnchorHex,
  reconstructScamPlaybook,
} from "@/lib/intelligence";
import { composeCasePayload } from "@/lib/neon";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;

  try {
    const payload = await composeCasePayload(auth.workspaceId, auth.caseId);
    const playbook = reconstructScamPlaybook(payload.events, payload.findings);
    const media_matrices = payload.evidence_files
      .filter((ef) => ["IMAGE", "AUDIO_WAV", "VIDEO_MP4"].includes(ef.source_type))
      .map((ef) =>
        buildMediaConsistencyMatrix({
          file_name: ef.original_name,
          source_type: ef.source_type,
          is_whatsapp_reencoded: ef.original_name.toUpperCase().includes("WA"),
        })
      );
    const anchor_digest_sha256 = computeBundleAnchorHex(payload);

    return NextResponse.json({
      case_id: payload.case_id,
      playbook,
      media_matrices,
      anchor_digest_sha256,
      case_diary_shortcode: `ST-${anchor_digest_sha256.slice(0, 12).toUpperCase()}`,
    });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to compute intelligence summary." },
      { status: 500 }
    );
  }
}
