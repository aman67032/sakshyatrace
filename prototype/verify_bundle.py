"""Standalone offline verifier for SakshyaTrace audit & BSA Sec. 63(4) JSON bundles.

Usage:
    python prototype/verify_bundle.py path/to/audit_export.json [--anchor <sha256_hex>]

Zero network calls. Verifies:
1. Review-decision SHA-256 hash chain from GENESIS_00000000 through tip.
2. Zero-hallucination invariant: every finding has >= 1 non-empty EvidencePointer.
3. Optional external Case-Diary / RFC-3161 anchor digest match.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


GENESIS_HASH = "GENESIS_00000000"


def compute_decision_hash(decision: Dict[str, Any], prev_hash: str) -> str:
    payload = "|".join(
        [
            str(decision.get("decision_id", "")),
            str(decision.get("finding_id", "")),
            str(decision.get("reviewer_id", "")),
            str(decision.get("action", "")),
            str(decision.get("note", "")),
            str(decision.get("decided_at_utc", "")),
            str(prev_hash),
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _extract_bundle_lists(bundle: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Support both internal CasePayload keys and exported BSA Dossier keys."""
    reviews = (
        bundle.get("hash_chained_review_decisions")
        or bundle.get("review_decisions")
        or bundle.get("reviews")
        or []
    )
    files = bundle.get("vault_files") or bundle.get("evidence_files") or []
    findings = bundle.get("findings_with_provenance") or bundle.get("findings") or []
    return files, findings, reviews


def _compute_findings_digest(findings: List[Dict[str, Any]]) -> str:
    """Deterministic SHA-256 digest of all findings & evidence pointers."""
    records = sorted(
        (
            {
                "finding_id": str(f.get("finding_id", "")),
                "category": str(f.get("category", "")),
                "is_alert": bool(f.get("is_alert", False)),
                "confidence": str(f.get("confidence", "")),
                "summary": str(f.get("summary", "")),
                "pointers": sorted(
                    f"{p.get('file_id', '')}|{p.get('sha256', '')}|{p.get('locator', '')}"
                    for p in (f.get("evidence_pointers") or [])
                ),
            }
            for f in findings
        ),
        key=lambda item: item["finding_id"],
    )
    canonical = json.dumps(records, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def compute_bundle_anchor(bundle: Dict[str, Any]) -> str:
    """Deterministic SHA-256 anchor digest suitable for Case Diary / external timestamping."""
    files, findings, reviews = _extract_bundle_lists(bundle)
    tip_hash = reviews[-1].get("entry_hash", GENESIS_HASH) if reviews else GENESIS_HASH
    evidence_hashes = sorted(
        f"{ef.get('file_id', '')}:{ef.get('sha256_hash', '')}"
        for ef in files
    )
    canonical = json.dumps(
        {
            "case_id": bundle.get("case_id", ""),
            "chain_tip_hash": tip_hash,
            "evidence_hashes": evidence_hashes,
            "findings_count": len(findings),
            "findings_digest_sha256": _compute_findings_digest(findings),
            "reviews_count": len(reviews),
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def verify_bundle(bundle: Dict[str, Any], expected_anchor: Optional[str] = None) -> Tuple[bool, Dict[str, Any]]:
    errors: List[str] = []
    _files, findings, reviews = _extract_bundle_lists(bundle)
    prev_hash = GENESIS_HASH

    for idx, dec in enumerate(reviews):
        if dec.get("prev_hash") != prev_hash:
            errors.append(
                f"review[{idx}] prev_hash mismatch: expected {prev_hash}, got {dec.get('prev_hash')}"
            )
        recomputed = compute_decision_hash(dec, prev_hash)
        if dec.get("entry_hash") != recomputed:
            errors.append(
                f"review[{idx}] entry_hash tamper detected: expected {recomputed}, got {dec.get('entry_hash')}"
            )
        prev_hash = str(dec.get("entry_hash", ""))

    unlinked_findings: List[str] = []
    for f in findings:
        ptrs = f.get("evidence_pointers") or []
        valid_ptrs = [
            p
            for p in ptrs
            if str(p.get("sha256", "")).strip()
            and str(p.get("locator", "")).strip()
            and str(p.get("raw_excerpt", "")).strip()
        ]
        if not valid_ptrs:
            unlinked_findings.append(str(f.get("finding_id", "UNKNOWN")))
    if unlinked_findings:
        errors.append(f"unlinked findings without EvidencePointer: {', '.join(unlinked_findings)}")

    anchor_digest = compute_bundle_anchor(bundle)
    if expected_anchor and anchor_digest.lower() != expected_anchor.strip().lower():
        errors.append(
            f"external anchor mismatch: expected {expected_anchor.strip().lower()}, computed {anchor_digest}"
        )

    report = {
        "ok": len(errors) == 0,
        "case_id": bundle.get("case_id"),
        "reviews_verified": len(reviews),
        "findings_verified": len(findings),
        "chain_tip_hash": prev_hash,
        "anchor_digest_sha256": anchor_digest,
        "case_diary_shortcode": f"ST-{anchor_digest[:12].upper()}",
        "errors": errors,
    }
    return len(errors) == 0, report


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify a SakshyaTrace audit export offline.")
    parser.add_argument("bundle_path", type=Path, help="Path to exported audit JSON file.")
    parser.add_argument("--anchor", type=str, default=None, help="Optional expected SHA-256 external anchor.")
    args = parser.parse_args()

    bundle = json.loads(args.bundle_path.read_text(encoding="utf-8"))
    ok, report = verify_bundle(bundle, expected_anchor=args.anchor)
    print(json.dumps(report, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
