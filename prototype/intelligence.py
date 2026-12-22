"""Phase 4 Evidence Intelligence: Scam Playbooks, Cross-Case Fingerprints & Media Matrix."""

from __future__ import annotations

import hashlib
import hmac
import re
from typing import Any, Dict, List, Optional

DIGITAL_ARREST_STAGES: List[Dict[str, Any]] = [
    {
        "stage_id": "FIRST_CONTACT",
        "label": "First Contact",
        "patterns": re.compile(r"\b(courier|fedex|customs|parcel|trai|telecom|sim\s+block|notice)\b", re.IGNORECASE),
    },
    {
        "stage_id": "AUTHORITY_CLAIM",
        "label": "Claim of Authority / Impersonation",
        "patterns": re.compile(r"\b(cbi|police|inspector|ed\b|rbi|ncb|supreme\s+court|cyber\s+cell|warrant|fir\b)\b", re.IGNORECASE),
    },
    {
        "stage_id": "ISOLATION_HOLD",
        "label": "Isolation / Continuous Call Hold",
        "patterns": re.compile(r"\b(video\s+call|stay\s+on\s+call|do\s+not\s+disconnect|don't\s+tell|confidential|digital\s+arrest)\b", re.IGNORECASE),
    },
    {
        "stage_id": "COERCION_THREAT",
        "label": "Threat / Coercion",
        "patterns": re.compile(r"\b(arrest|jail|money\s+laundering|freeze|seize|court\s+order|non[- ]bailable|urgent)\b", re.IGNORECASE),
    },
    {
        "stage_id": "PAYMENT_DEMAND",
        "label": "Payment / Verification Deposit Demand",
        "patterns": re.compile(r"\b(transfer|upi|utr|verification\s+account|rbi\s+account|bail|settlement|peti|khoka|₹|inr|rs\.?)\b", re.IGNORECASE),
    },
    {
        "stage_id": "EVIDENCE_DELETION",
        "label": "Evidence Deletion / Chat Gap",
        "patterns": re.compile(r"\b(delete|clear\s+chat|erase|this\s+message\s+was\s+deleted)\b", re.IGNORECASE),
    },
]


def reconstruct_scam_playbook(
    events: List[Dict[str, Any]],
    findings: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Map multi-source events & findings onto the Digital Arrest / Coercion playbook."""
    matched_stages: List[Dict[str, Any]] = []
    missing_stages: List[Dict[str, Any]] = []

    for stage in DIGITAL_ARREST_STAGES:
        hits: List[Dict[str, Any]] = []
        for ev in events:
            excerpt = str(ev.get("raw_excerpt", ""))
            if stage["patterns"].search(excerpt):
                hits.append(
                    {
                        "event_id": ev.get("event_id"),
                        "file_id": ev.get("file_id"),
                        "locator": ev.get("source_locator"),
                        "ts_utc": ev.get("ts_utc"),
                        "raw_excerpt": excerpt[:180],
                    }
                )
        # Also infer EVIDENCE_DELETION from TIMELINE_GAP findings
        if stage["stage_id"] == "EVIDENCE_DELETION" and not hits:
            for f in findings:
                if f.get("category") == "TIMELINE_GAP":
                    hits.append(
                        {
                            "finding_id": f.get("finding_id"),
                            "locator": "timeline:gap",
                            "raw_excerpt": str(f.get("summary", ""))[:180],
                        }
                    )
        # Also infer PAYMENT_DEMAND from verified bank transfers
        if stage["stage_id"] == "PAYMENT_DEMAND" and not hits:
            for ev in events:
                if ev.get("event_type") in ("BANK_TX", "PAYMENT_TRANSFER") or ev.get("utr_ref"):
                    hits.append(
                        {
                            "event_id": ev.get("event_id"),
                            "file_id": ev.get("file_id"),
                            "locator": ev.get("source_locator"),
                            "ts_utc": ev.get("ts_utc"),
                            "raw_excerpt": str(ev.get("raw_excerpt", ""))[:180],
                        }
                    )

        if hits:
            matched_stages.append(
                {
                    "stage_id": stage["stage_id"],
                    "label": stage["label"],
                    "status": "OBSERVED",
                    "hit_count": len(hits),
                    "evidence_samples": hits[:3],
                }
            )
        else:
            missing_stages.append(
                {
                    "stage_id": stage["stage_id"],
                    "label": stage["label"],
                    "status": "NOT_OBSERVED_IN_SUPPLIED_FILES",
                }
            )

    coverage_ratio = round(len(matched_stages) / len(DIGITAL_ARREST_STAGES), 2)
    return {
        "playbook_name": "Digital Arrest / Authority-Impersonation Playbook",
        "stages_matched": len(matched_stages),
        "stages_total": len(DIGITAL_ARREST_STAGES),
        "coverage_ratio": coverage_ratio,
        "matched": matched_stages,
        "missing": missing_stages,
        "interpretation_note": (
            "Alignment indicates behavioral similarity across supplied records — not proof of a specific "
            "crime category or offender identity. Missing stages may still exist outside supplied files."
        ),
    }


def compute_case_fingerprints(
    identifiers: Dict[str, List[str]],
    *,
    key_material: str,
) -> Dict[str, Any]:
    """Compute HMAC-SHA256 keyed hashes of normalized identifiers for cross-case linking.

    Privacy caveat: keyed hashes prevent casual raw-list sharing across stations, but anyone
    holding the HMAC key can brute-force low-entropy values (e.g., 10-digit Indian phone numbers).
    """
    key_bytes = key_material.encode("utf-8")
    out: Dict[str, List[str]] = {}
    for kind, values in identifiers.items():
        digests = set()
        for raw in values:
            norm = re.sub(r"\s+", "", str(raw).strip().lower())
            if not norm:
                continue
            digest = hmac.new(key_bytes, f"{kind}:{norm}".encode("utf-8"), hashlib.sha256).hexdigest()
            digests.add(f"fp_{digest[:24]}")
        out[kind] = sorted(digests)

    return {
        "scheme": "HMAC-SHA256-truncated-96bit",
        "compatible_export": "I4C_SAMANVAYA_INDICATOR_BUNDLE_V1",
        "fingerprints": out,
        "privacy_caveat": (
            "Keyed hashing alone is NOT full anonymization against a key holder (low-entropy phone numbers "
            "can be dictionary-guessed). Restrict key custody to authorized nodal officers."
        ),
    }


def build_media_consistency_matrix(
    *,
    file_name: str,
    source_type: str,
    has_c2pa_manifest: Optional[bool] = None,
    is_whatsapp_reencoded: bool = False,
    enf_status: Optional[str] = None,
    ela_status: Optional[str] = None,
    metadata_status: Optional[str] = None,
    av_enf_crosscheck: Optional[str] = None,
) -> Dict[str, Any]:
    """Return a structured 6-row Media Consistency Matrix instead of a binary REAL/FAKE label."""
    reencode_state = "RECOMPRESSED_SOCIAL_MEDIA" if is_whatsapp_reencoded else "UNCONFIRMED_ORIGINAL"
    rows = [
        {
            "check": "Container / EXIF History",
            "result": metadata_status or ("STRIPPED_NORMAL_FOR_WA" if is_whatsapp_reencoded else "NEEDS_REVIEW"),
            "note": "Metadata absence does not prove tampering; editor signatures warrant inspection.",
        },
        {
            "check": "C2PA / IT-Rules 2026 Provenance",
            "result": (
                "SIGNED_MANIFEST_PRESENT"
                if has_c2pa_manifest is True
                else "ABSENT_NOT_PROOF_OF_FAKE"
            ),
            "note": "Per Feb 2026 synthetic-media rules, platforms may attach labels; absence proves nothing.",
        },
        {
            "check": "Compression / Re-encode Generation",
            "result": reencode_state,
            "note": "Social-app recompression degrades ELA, PRNU, and high-frequency splice cues.",
        },
        {
            "check": "Pixel ELA / Copy-Move Check",
            "result": (
                ela_status
                if ela_status
                else ("INCONCLUSIVE_RECOMPRESSED" if is_whatsapp_reencoded and source_type == "IMAGE" else "NOT_APPLICABLE")
            ),
            "note": "Spatial ELA flattens under re-compression, whereas 8x8 DCT Double-Quantization can still expose pre-WhatsApp edits.",
        },
        {
            "check": "Audio 50/100/150 Hz ENF Continuity",
            "result": enf_status or ("NOT_APPLICABLE" if source_type not in ("AUDIO_WAV", "VIDEO_MP4") else "NOT_RUN"),
            "note": "Discontinuities may also arise from pauses or codec frame drops.",
        },
        {
            "check": "Optical Flicker & A/V ENF Cross-Check",
            "result": (
                av_enf_crosscheck
                if av_enf_crosscheck
                else ("NOT_APPLICABLE" if source_type != "VIDEO_MP4" else "AVAILABLE_IN_VIDEO_HUD")
            ),
            "note": "Rolling-shutter light flicker requires unclipped indoor lighting; mismatches can indicate dubbed audio.",
        },
    ]
    return {
        "file_name": file_name,
        "source_type": source_type,
        "rows": rows,
        "overall_policy": "NO_BINARY_REAL_FAKE_VERDICT — evaluate each row independently.",
    }
