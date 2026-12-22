import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireWorkspaceAuth } from "@/lib/auth";
import { composeCasePayload } from "@/lib/neon";

export const dynamic = "force-dynamic";

function computeBundleAnchor(payload: Awaited<ReturnType<typeof composeCasePayload>>): string {
  const tipHash =
    payload.reviews.length > 0
      ? payload.reviews[payload.reviews.length - 1].entry_hash
      : "GENESIS_00000000";
  const evidenceHashes = payload.evidence_files
    .map((ef) => `${ef.file_id}:${ef.sha256_hash}`)
    .sort();
  const canonical = JSON.stringify({
    case_id: payload.case_id,
    chain_tip_hash: tipHash,
    evidence_hashes: evidenceHashes,
    findings_count: payload.findings.length,
    reviews_count: payload.reviews.length,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export async function GET(req: Request) {
  const { auth, error } = requireWorkspaceAuth(req);
  if (error) return error;
  try {
    const payload = await composeCasePayload(auth.workspaceId, auth.caseId);
    const anchor = computeBundleAnchor(payload);
    const dossier = {
      report_type: "SakshyaTrace BSA-2023 Sec. 63 Verification Dossier",
      exported_at_utc: new Date().toISOString(),
      case_id: payload.case_id,
      session_role: auth.role,
      audit_chain_valid: payload.audit_chain_valid,
      anchor_digest_sha256: anchor,
      case_diary_shortcode: `ST-${anchor.slice(0, 12).toUpperCase()}`,
      metrics: payload.metrics,
      vault_files: payload.evidence_files.map((f) => ({
        file_id: f.file_id,
        original_name: f.original_name,
        source_type: f.source_type,
        sha256_hash: f.sha256_hash,
      })),
      findings_with_provenance: payload.findings,
      hash_chained_review_decisions: payload.reviews,
    };

    return NextResponse.json(dossier, {
      headers: {
        "Content-Disposition": `attachment; filename="${payload.case_id}_audit_dossier.json"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Failed to export audit dossier." },
      { status: 500 }
    );
  }
}
