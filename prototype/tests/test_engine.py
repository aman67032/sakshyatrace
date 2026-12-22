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


def test_jfif_spoofed_wa_alibi_and_djpeg_laundering_detection(tmp_path: Path):
    import io
    import numpy as np
    from PIL import Image, ImageDraw

    in_dir = tmp_path / "jpeg_forensics_in"
    in_dir.mkdir()

    rng = np.random.default_rng(19)
    w, h = 800, 600
    yy, xx = np.mgrid[0:h, 0:w]
    base = (
        172.0
        + 26.0 * np.sin(xx / 13.0) * np.cos(yy / 17.0)
        + 15.0 * np.cos((xx + yy) / 7.0)
        + 11.0 * np.sin((2 * xx - yy) / 5.3)
        + rng.normal(0, 9.0, size=(h, w))
    )
    rgb = np.stack([np.clip(base + 5, 0, 255), np.clip(base, 0, 255), np.clip(base - 6, 0, 255)], axis=-1).astype(
        np.uint8
    )
    orig = Image.fromarray(rgb, mode="RGB")

    # 1. Primary Q1 = 58 JPEG compression
    b_q1 = io.BytesIO()
    orig.save(b_q1, format="JPEG", quality=58, subsampling="4:2:0")
    after_q1 = Image.open(io.BytesIO(b_q1.getvalue())).convert("RGB")

    # Control: Genuine unforged Q58 JPEG forwarded via WhatsApp (progressive JFIF, Q2=75, 4:2:0, 0 EXIF)
    after_q1.save(
        str(in_dir / "IMG-20261014-WA0010.jpg"),
        format="JPEG",
        quality=75,
        progressive=True,
        subsampling="4:2:0",
    )

    # Attack A: Pre-WhatsApp spliced patch laundered through WhatsApp (0 EXIF, progressive JFIF, Q2=75, 4:2:0)
    forged_arr = np.array(after_q1)
    py, px = np.mgrid[0:144, 0:240]
    patch = (
        168.0
        + 25.0 * np.sin(px / 11.0) * np.cos(py / 15.0)
        + 14.0 * np.cos((px - py) / 6.1)
        + rng.normal(0, 9.5, size=(144, 240))
    )
    forged_arr[200:344, 260:500, :] = np.clip(patch[:, :, None], 0, 255).astype(np.uint8)
    forged_pil = Image.fromarray(forged_arr)
    ImageDraw.Draw(forged_pil).text((285, 260), "PAID INR 45,000.00", fill=(20, 20, 20))
    forged_pil.save(
        str(in_dir / "IMG-20261014-WA0011.jpg"),
        format="JPEG",
        quality=75,
        progressive=True,
        subsampling="4:2:0",
    )

    # Attack B: Editor export (Q=95, 4:4:4 chroma, EXIF stripped) renamed to spoof a WhatsApp forward
    forged_pil.save(
        str(in_dir / "IMG-20261014-WA0012.jpg"),
        format="JPEG",
        quality=95,
        progressive=False,
        subsampling="4:4:4",
    )

    out = run_case_analysis("CASE-JPEG-FORENSICS", in_dir, tmp_path / "vault", tmp_path / "jf.db")
    findings = out["findings"]

    # Control WA0010: recovers pre-WA Q1 (~57-59), emits 0 alerts
    ctrl_alerts = [
        f for f in findings if f["is_alert"] and any("WA0010" in p["original_name"] for p in f["evidence_pointers"])
    ]
    assert ctrl_alerts == []
    ctrl_benign = next(
        f for f in findings if any("WA0010" in p["original_name"] for p in f["evidence_pointers"])
    )
    assert ctrl_benign["category"] == "BENIGN_REENCODE_WARNING"
    assert 55 <= ctrl_benign["metadata"]["estimated_pre_wa_q1"] <= 60

    # Attack A (WA0011): EXIF is 0, yet DJPEG laundering splice is caught as PIXEL_FORENSIC_ANOMALY (UNCERTAIN)
    djpeg_alert = next(
        f
        for f in findings
        if f["category"] == "PIXEL_FORENSIC_ANOMALY"
        and any("WA0011" in p["original_name"] for p in f["evidence_pointers"])
    )
    assert djpeg_alert["is_alert"] is True
    assert djpeg_alert["confidence"] == "UNCERTAIN"
    assert 55 <= djpeg_alert["metadata"]["estimated_pre_wa_q1"] <= 60
    assert djpeg_alert["metadata"]["laundered_patch"]["effect_size_d"] >= 1.65

    # Attack B (WA0012): Spoofed '-WA' filename caught by 4:4:4 subsampling & Q95 DQT mismatch
    spoof_alert = next(
        f
        for f in findings
        if f["category"] == "METADATA_TAMPER"
        and any("WA0012" in p["original_name"] for p in f["evidence_pointers"])
    )
    assert spoof_alert["is_alert"] is True
    assert spoof_alert["metadata"]["chroma_subsampling"] == "4:4:4"
    assert spoof_alert["metadata"]["estimated_q2"] >= 91


def test_whatsapp_hd_exif_and_motion_photo_no_false_positives(tmp_path: Path):
    import io
    import numpy as np
    from PIL import Image

    in_dir = tmp_path / "wa_fp_check"
    in_dir.mkdir()

    # Create a natural-looking image with rich 2D texture and save as Q=92 HD JPEG with EXIF and trailer bytes
    rng = np.random.default_rng(123)
    yy, xx = np.mgrid[0:480, 0:640]
    base = 128.0 + 35.0 * np.sin(xx / 9.0) + 25.0 * np.cos(yy / 11.0) + rng.normal(0, 14.0, (480, 640))
    rgb = np.stack([np.clip(base, 0, 255)] * 3, axis=-1).astype(np.uint8)
    img = Image.fromarray(rgb)

    # 1. Real WhatsApp HD / Document image with EXIF + Q=92 + 4:2:0
    exif = img.getexif()
    exif[0x010F] = "Apple"
    exif[0x0110] = "iPhone 15"
    b1 = io.BytesIO()
    img.save(b1, format="JPEG", quality=92, subsampling="4:2:0", exif=exif.tobytes())
    (in_dir / "IMG-20261014-WA0020.jpg").write_bytes(b1.getvalue())

    # 2. Android Motion Photo / Ultra HDR JPEG with trailing bytes after EOI
    b2 = io.BytesIO()
    img.save(b2, format="JPEG", quality=80, progressive=True, subsampling="4:2:0")
    (in_dir / "IMG-20261014-WA0021.jpg").write_bytes(b2.getvalue() + b"\x00" * 512)

    out = run_case_analysis("CASE-WA-NO-FP", in_dir, tmp_path / "vault", tmp_path / "fp.db")
    alerts = [f for f in out["findings"] if f["is_alert"]]
    assert alerts == [], f"Unexpected false positives on benign WhatsApp images: {alerts}"


def test_mp4_isobmff_double_gop_forensics():
    import shutil
    import subprocess

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("ffmpeg not available")

    from mp4_forensics import inspect_mp4_forensics

    import tempfile

    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        cam_mp4 = tdir / "cam_g23.mp4"
        wa_double = tdir / "VID-20261014-WA0001.mp4"
        wa_single = tdir / "VID-20261014-WA0002.mp4"

        subprocess.run(
            [
                ffmpeg, "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=8",
                "-c:v", "libx264", "-g", "23", "-keyint_min", "23", "-sc_threshold", "0",
                "-crf", "29", "-pix_fmt", "yuv420p", str(cam_mp4),
            ],
            check=True,
            capture_output=True,
        )
        subprocess.run(
            [
                ffmpeg, "-y", "-i", str(cam_mp4), "-map_metadata", "-1",
                "-c:v", "libx264", "-profile:v", "baseline", "-g", "60", "-keyint_min", "60",
                "-sc_threshold", "0", "-crf", "24", "-movflags", "+faststart", str(wa_double),
            ],
            check=True,
            capture_output=True,
        )
        subprocess.run(
            [
                ffmpeg, "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=8",
                "-map_metadata", "-1", "-c:v", "libx264", "-profile:v", "baseline",
                "-g", "60", "-keyint_min", "60", "-sc_threshold", "0", "-crf", "24",
                "-movflags", "+faststart", str(wa_single),
            ],
            check=True,
            capture_output=True,
        )

        r_double = inspect_mp4_forensics(wa_double.read_bytes(), wa_double.name)
        assert r_double["is_isobmff"] is True
        assert r_double["avc_profile_name"] == "Baseline"
        assert r_double["secondary_gop_g2"] == 60
        assert r_double["recovered_pre_transcode_gop_g1"] is not None
        assert r_double["double_gop_z"] >= 5.5
        assert "x264 Bitstream SEI" in r_double["encoder_signatures"]

        r_single = inspect_mp4_forensics(wa_single.read_bytes(), wa_single.name)
        assert r_single["is_isobmff"] is True
        assert r_single["recovered_pre_transcode_gop_g1"] is None
