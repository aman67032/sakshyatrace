"""Pytest verification suite for SakshyaTrace (real ENF-WHU-Dataset + zero-PII Case-SYN-001)."""

from __future__ import annotations

import sqlite3
import sys
from datetime import datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from engine import Finding, record_review_decision, run_case_analysis, sha256_file, verify_audit_chain
from generate_synthetic_case import generate_case


@pytest.fixture()
def case_run(tmp_path: Path):
    data_dir = tmp_path / "data"
    vault_dir = tmp_path / "vault"
    db_path = tmp_path / "test_sakshya.db"
    generate_case(data_dir)
    pre_hashes = {p.name: sha256_file(p) for p in data_dir.iterdir() if p.is_file()}
    output = run_case_analysis("CASE-SYN-TEST", data_dir, vault_dir, db_path)
    post_hashes = {p.name: sha256_file(p) for p in data_dir.iterdir() if p.is_file()}
    return output, pre_hashes, post_hashes, vault_dir, db_path, data_dir


def test_source_immutability_and_vault_hashes(case_run):
    output, pre_hashes, post_hashes, _, _, _ = case_run
    assert pre_hashes == post_hashes
    for ef in output["evidence_files"]:
        assert ef["sha256_hash"] == pre_hashes[ef["original_name"]]
        assert sha256_file(Path(ef["vault_copy_path"])) == ef["sha256_hash"]


def test_expected_detections_on_real_whu_enf_and_case(case_run):
    output, *_ = case_run
    findings = output["findings"]
    cats = {f["category"] for f in findings if f["is_alert"]}
    expected = {
        "CONTRADICTION",
        "METADATA_TAMPER",
        "TIMELINE_GAP",
        "AMBIGUOUS_TZ",
        "ENF_TIMESTAMP_RECOVERED",
        "ENF_SPLICE_DETECTED",
        "CODED_SLANG_CLAIM",
    }
    assert expected.issubset(cats)
    assert cats == expected

    for f in findings:
        assert len(f["evidence_pointers"]) >= 1
        for p in f["evidence_pointers"]:
            assert p["sha256"] and p["locator"] and p["raw_excerpt"]

    enf_ts = next(f for f in findings if f["category"] == "ENF_TIMESTAMP_RECOVERED")
    assert enf_ts["metadata"]["correlation_r"] >= 0.75
    true_dt = datetime.fromisoformat("2026-10-14T11:12:00+05:30")
    est_dt = datetime.fromisoformat(enf_ts["metadata"]["matched_start_iso"])
    assert abs((est_dt - true_dt).total_seconds()) <= 4.0

    enf_cut = next(f for f in findings if f["category"] == "ENF_SPLICE_DETECTED")
    assert 87.0 <= enf_cut["metadata"]["cut_sec"] <= 93.0


def test_benign_wa_and_real_h0_controls_zero_false_positives(case_run):
    output, *_ = case_run
    findings = output["findings"]
    all_cats = {f["category"] for f in findings}
    assert "BENIGN_REENCODE_WARNING" in all_cats
    assert "ENF_LOW_SNR_INCONCLUSIVE" in all_cats

    for f in findings:
        if f["category"] == "METADATA_TAMPER":
            assert all("IMG-20261014-WA0004" not in p["original_name"] for p in f["evidence_pointers"])
        if f["category"] == "ENF_TIMESTAMP_RECOVERED":
            assert all("real_whu_h0_no_enf" not in p["original_name"] for p in f["evidence_pointers"])


def test_slang_surfaced_as_uncertain_without_coercing_ledger_float(case_run):
    output, *_ = case_run
    wa_events = [e for e in output["events"] if e["source_type"] == "WHATSAPP_TXT"]
    slang_ev = next(e for e in wa_events if "2 peti" in e["raw_excerpt"])
    assert slang_ev["amount_inr"] is None

    slang_fnd = next(f for f in output["findings"] if f["category"] == "CODED_SLANG_CLAIM")
    assert slang_fnd["confidence"] == "UNCERTAIN"
    assert slang_fnd["metadata"]["candidate_inr"] == 200_000.0
    assert slang_fnd["evidence_pointers"][0]["locator"] == "line:13"


def test_arbitrary_filenames_and_mp4_gps_ingested(tmp_path: Path):
    in_dir = tmp_path / "custom_in"
    in_dir.mkdir()
    (in_dir / "sbi_export_custom.csv").write_text(
        "timestamp_utc,utr_ref,txn_type,amount_inr,counterparty\n"
        "2026-10-14T05:37:12Z,UTR9998887771,DEBIT,5000.00,SCAM_DESK\n",
        encoding="utf-8",
    )
    (in_dir / "WhatsApp Chat with Seller.txt").write_text(
        "14/10/2026, 11:05 am - Seller: Paid ₹50k on UTR9998887771 and 1 khoka pending\n",
        encoding="utf-8",
    )
    (in_dir / "suspect_clip.mp4").write_bytes(
        b"\x00\x00\x00\x18ftypmp42moovudta\xa9xyz+28.5449+077.3331/CapCut"
    )
    out = run_case_analysis("CASE-CUSTOM", in_dir, tmp_path / "v", tmp_path / "c.db")
    cats = {f["category"] for f in out["findings"]}
    assert "CONTRADICTION" in cats
    assert "CODED_SLANG_CLAIM" in cats
    assert "VIDEO_GRID_PRIVACY_AUDIT" in cats
    vid_f = next(f for f in out["findings"] if f["category"] == "VIDEO_GRID_PRIVACY_AUDIT")
    assert vid_f["metadata"]["gps_coordinates"] == "+28.5449,+077.3331"


def test_zero_hallucination_validator_rejects_empty_pointers():
    with pytest.raises(ValidationError):
        Finding(
            finding_id="BAD-1",
            category="CONTRADICTION",
            is_alert=True,
            confidence="HIGH",
            summary="Should fail without source pointer",
            evidence_pointers=[],
        )


def test_audit_chain_verification_and_tamper_detection(case_run):
    output, _, _, _, db_path, _ = case_run
    record_review_decision(db_path, output["findings"][0]["finding_id"], "IO_TEST", "CONFIRMED", "Verified line")
    record_review_decision(db_path, output["findings"][1]["finding_id"], "IO_TEST", "CONFIRMED", "Verified pdf")
    assert verify_audit_chain(db_path) is True

    conn = sqlite3.connect(str(db_path))
    conn.execute("UPDATE review_decisions SET action='REJECTED_FALSE_ALARM' WHERE seq=1")
    conn.commit()
    conn.close()
    assert verify_audit_chain(db_path) is False
