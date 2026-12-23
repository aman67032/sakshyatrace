import { createHash } from "node:crypto";
import type { CasePayload, Finding, TimelineEvent } from "@/lib/types";

const DIGITAL_ARREST_STAGES: Array<{
  stage_id: string;
  label: string;
  pattern: RegExp;
}> = [
  {
    stage_id: "FIRST_CONTACT",
    label: "First Contact",
    pattern: /\b(courier|fedex|customs|parcel|trai|telecom|sim\s+block|notice)\b/i,
  },
  {
    stage_id: "AUTHORITY_CLAIM",
    label: "Claim of Authority / Impersonation",
    pattern: /\b(cbi|police|inspector|ed\b|rbi|ncb|supreme\s+court|cyber\s+cell|warrant|fir\b)\b/i,
  },
  {
    stage_id: "ISOLATION_HOLD",
    label: "Isolation / Continuous Call Hold",
    pattern: /\b(video\s+call|stay\s+on\s+call|do\s+not\s+disconnect|don't\s+tell|confidential|digital\s+arrest)\b/i,
  },
  {
    stage_id: "COERCION_THREAT",
    label: "Threat / Coercion",
    pattern: /\b(arrest|jail|money\s+laundering|freeze|seize|court\s+order|non[- ]bailable|urgent)\b/i,
  },
  {
    stage_id: "PAYMENT_DEMAND",
    label: "Payment / Verification Deposit Demand",
    pattern: /\b(transfer|upi|utr|verification\s+account|rbi\s+account|bail|settlement|peti|khoka|₹|inr|rs\.?)\b/i,
  },
  {
    stage_id: "EVIDENCE_DELETION",
    label: "Evidence Deletion / Chat Gap",
    pattern: /\b(delete|clear\s+chat|erase|this\s+message\s+was\s+deleted)\b/i,
  },
];

export function reconstructScamPlaybook(events: TimelineEvent[], findings: Finding[]) {
  const matched: Array<{
    stage_id: string;
    label: string;
    status: "OBSERVED";
    hit_count: number;
    evidence_samples: Array<Record<string, unknown>>;
  }> = [];
  const missing: Array<{
    stage_id: string;
    label: string;
    status: "NOT_OBSERVED_IN_SUPPLIED_FILES";
  }> = [];

  for (const stage of DIGITAL_ARREST_STAGES) {
    const hits: Array<Record<string, unknown>> = [];
    for (const ev of events) {
      if (stage.pattern.test(ev.raw_excerpt || "")) {
        hits.push({
          event_id: ev.event_id,
          file_id: ev.file_id,
          locator: ev.source_locator,
          ts_utc: ev.ts_utc,
          raw_excerpt: (ev.raw_excerpt || "").slice(0, 180),
        });
      }
    }
    if (stage.stage_id === "EVIDENCE_DELETION" && hits.length === 0) {
      for (const f of findings) {
        if (f.category === "TIMELINE_GAP") {
          hits.push({
            finding_id: f.finding_id,
            locator: "timeline:gap",
            raw_excerpt: (f.summary || "").slice(0, 180),
          });
        }
      }
    }
    if (stage.stage_id === "PAYMENT_DEMAND" && hits.length === 0) {
      for (const ev of events) {
        if (ev.event_type === "BANK_TX" || ev.event_type === "PAYMENT_TRANSFER" || ev.utr_ref) {
          hits.push({
            event_id: ev.event_id,
            file_id: ev.file_id,
            locator: ev.source_locator,
            ts_utc: ev.ts_utc,
            raw_excerpt: (ev.raw_excerpt || "").slice(0, 180),
          });
        }
      }
    }

    if (hits.length > 0) {
      matched.push({
        stage_id: stage.stage_id,
        label: stage.label,
        status: "OBSERVED",
        hit_count: hits.length,
        evidence_samples: hits.slice(0, 3),
      });
    } else {
      missing.push({
        stage_id: stage.stage_id,
        label: stage.label,
        status: "NOT_OBSERVED_IN_SUPPLIED_FILES",
      });
    }
  }

  return {
    playbook_name: "Digital Arrest / Authority-Impersonation Playbook",
    stages_matched: matched.length,
    stages_total: DIGITAL_ARREST_STAGES.length,
    coverage_ratio: Number((matched.length / DIGITAL_ARREST_STAGES.length).toFixed(2)),
    matched,
    missing,
    interpretation_note:
      "Alignment indicates behavioral similarity across supplied records — not proof of a specific crime category or offender identity. Missing stages may still exist outside supplied files.",
  };
}

export function buildMediaConsistencyMatrix(params: {
  file_name: string;
  source_type: string;
  is_whatsapp_reencoded?: boolean;
}) {
  const isWa = Boolean(params.is_whatsapp_reencoded);
  return {
    file_name: params.file_name,
    source_type: params.source_type,
    rows: [
      {
        check: "Container / EXIF History",
        result: isWa ? "STRIPPED_NORMAL_FOR_WA" : "NEEDS_REVIEW",
        note: "Metadata absence does not prove tampering; editor signatures warrant inspection.",
      },
      {
        check: "C2PA / IT-Rules 2026 Provenance",
        result: "ABSENT_NOT_PROOF_OF_FAKE",
        note: "Per Feb 2026 synthetic-media rules, platforms may attach labels; absence proves nothing.",
      },
      {
        check: "Compression / Re-encode Generation",
        result: isWa ? "RECOMPRESSED_SOCIAL_MEDIA" : "UNCONFIRMED_ORIGINAL",
        note: "Social-app recompression degrades ELA, PRNU, and high-frequency splice cues.",
      },
      {
        check: "Pixel ELA / Copy-Move Check",
        result: isWa && params.source_type === "IMAGE" ? "INCONCLUSIVE_RECOMPRESSED" : "NOT_APPLICABLE",
        note: "Canvas ELA is a visual triage indicator only, never standalone forgery proof.",
      },
      {
        check: "Audio 50/100/150 Hz ENF Continuity",
        result:
          params.source_type === "AUDIO_WAV" || params.source_type === "VIDEO_MP4"
            ? "SEE_ENF_FINDING"
            : "NOT_APPLICABLE",
        note: "Discontinuities may also arise from pauses or codec frame drops.",
      },
      {
        check: "Optical Flicker & A/V ENF Cross-Check",
        result: params.source_type === "VIDEO_MP4" ? "AVAILABLE_IN_VIDEO_HUD" : "NOT_APPLICABLE",
        note: "Rolling-shutter light flicker requires unclipped indoor lighting; mismatches can indicate dubbed audio.",
      },
    ],
    overall_policy: "NO_BINARY_REAL_FAKE_VERDICT — evaluate each row independently.",
  };
}

export function computeFindingsDigestHex(findings: Finding[]): string {
  const records = [...findings]
    .map((f) => ({
      category: String(f.category ?? ""),
      confidence: String(f.confidence ?? ""),
      finding_id: String(f.finding_id ?? ""),
      is_alert: Boolean(f.is_alert),
      pointers: (f.evidence_pointers ?? [])
        .map((p) => `${p.file_id ?? ""}|${p.sha256 ?? ""}|${p.locator ?? ""}`)
        .sort(),
      summary: String(f.summary ?? ""),
    }))
    .sort((a, b) => a.finding_id.localeCompare(b.finding_id));
  return createHash("sha256").update(JSON.stringify(records), "utf8").digest("hex");
}

export function computeBundleAnchorHex(payload: CasePayload): string {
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
    findings_digest_sha256: computeFindingsDigestHex(payload.findings),
    reviews_count: payload.reviews.length,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
