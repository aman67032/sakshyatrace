"""Tests for Phase 4 Playbook reconstruction, keyed-hash fingerprints, and Media Consistency Matrix."""

from __future__ import annotations

import sys
from pathlib import Path

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from intelligence import (
    build_media_consistency_matrix,
    compute_case_fingerprints,
    reconstruct_scam_playbook,
)


def test_digital_arrest_playbook_mapping_and_missing_stages() -> None:
    events = [
        {"event_id": "E1", "file_id": "F1", "source_locator": "line:1", "raw_excerpt": "CBI Inspector calling regarding FedEx parcel"},
        {"event_id": "E2", "file_id": "F1", "source_locator": "line:2", "raw_excerpt": "Stay on video call, digital arrest, do not disconnect"},
        {"event_id": "E3", "file_id": "F2", "source_locator": "row:3", "event_type": "BANK_TX", "utr_ref": "UTR11111111", "raw_excerpt": "Transfer INR 45,000"},
    ]
    pb = reconstruct_scam_playbook(events, [])
    matched_ids = {s["stage_id"] for s in pb["matched"]}
    missing_ids = {s["stage_id"] for s in pb["missing"]}
    assert {"FIRST_CONTACT", "AUTHORITY_CLAIM", "ISOLATION_HOLD", "PAYMENT_DEMAND"}.issubset(matched_ids)
    assert "EVIDENCE_DELETION" in missing_ids
    assert 0.5 <= pb["coverage_ratio"] < 1.0


def test_keyed_hash_fingerprints_are_deterministic_and_key_isolated() -> None:
    ids = {"upi_vpa": ["Scam.Help@okaxis"], "phone": ["+91 98765 43210"]}
    fp1 = compute_case_fingerprints(ids, key_material="station-key-A")
    fp2 = compute_case_fingerprints(ids, key_material="station-key-A")
    fp3 = compute_case_fingerprints(ids, key_material="station-key-B")
    assert fp1["fingerprints"] == fp2["fingerprints"]
    assert fp1["fingerprints"] != fp3["fingerprints"]
    assert "scam.help@okaxis" not in str(fp1)


def test_media_matrix_marks_wa_image_inconclusive_instead_of_binary_fake() -> None:
    matrix = build_media_consistency_matrix(
        file_name="IMG-WA.jpg",
        source_type="IMAGE",
        has_c2pa_manifest=False,
        is_whatsapp_reencoded=True,
    )
    by_check = {r["check"]: r["result"] for r in matrix["rows"]}
    assert by_check["Pixel ELA / Copy-Move Check"] == "INCONCLUSIVE_RECOMPRESSED"
    assert by_check["C2PA / IT-Rules 2026 Provenance"] == "ABSENT_NOT_PROOF_OF_FAKE"
