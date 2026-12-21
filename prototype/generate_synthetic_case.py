"""Build Case-SYN-001 combining REAL MIT-licensed ENF-WHU-Dataset audio/grid data with zero-PII cyber-fraud records."""

from __future__ import annotations

import csv
import json
import sys
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Tuple

import fitz  # PyMuPDF
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from enf import extract_reference_enf_from_wav
from fetch_real_enf_data import fetch_all

IST = timezone(timedelta(hours=5, minutes=30))
DATA_DIR = ROOT / "data" / "case_syn_001"
REAL_ENF_DIR = ROOT / "data" / "real_enf_whu"


def _write_bank_statement(out_dir: Path) -> None:
    rows = [
        ("2026-10-14T04:10:00Z", "UTR4288109901", "DEBIT", "1200.00", "SYN_MERCHANT_A", "UPI/grocery"),
        ("2026-10-14T04:32:15Z", "UTR4288109905", "CREDIT", "15000.00", "SYN_EMPLOYER", "NEFT/salary_adv"),
        ("2026-10-14T04:55:40Z", "UTR4288109911", "DEBIT", "850.00", "SYN_PHARMACY", "UPI/meds"),
        ("2026-10-14T05:14:20Z", "UTR4288109915", "DEBIT", "2000.00", "SYN_UTILITY", "UPI/electricity"),
        ("2026-10-14T05:37:12Z", "UTR4288109921", "DEBIT", "4500.00", "SYN_REFUND_DESK", "UPI/refund_verify"),
        ("2026-10-14T05:49:00Z", "UTR4288109930", "DEBIT", "310.00", "SYN_TRANSIT", "UPI/metro"),
        ("2026-10-14T06:21:00Z", "UTR4288109988", "DEBIT", "80000.00", "SYN_ESCROW_ACCT", "IMPS/clearance_fee"),
        ("2026-10-14T07:10:05Z", "UTR4288109992", "DEBIT", "499.00", "SYN_TELECOM", "UPI/recharge"),
        ("2026-10-14T08:05:30Z", "UTR4288109995", "CREDIT", "500.00", "SYN_FRIEND_B", "UPI/split"),
        ("2026-10-14T09:12:44Z", "UTR4288109997", "DEBIT", "1100.00", "SYN_FUEL_STN", "UPI/fuel"),
        ("2026-10-14T10:30:00Z", "UTR4288109998", "DEBIT", "650.00", "SYN_DINER", "UPI/lunch"),
        ("2026-10-14T12:15:00Z", "UTR4288109999", "DEBIT", "250.00", "SYN_BOOKSHOP", "UPI/stationery"),
    ]
    with (out_dir / "bank_statement.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["timestamp_utc", "utr_ref", "txn_type", "amount_inr", "counterparty", "narration"])
        w.writerows(rows)


def _write_telecom_cdr(out_dir: Path) -> None:
    rows = [
        ("2026-10-14T10:50:10", "+05:30", "+91-90000-00001", "+91-90000-00002", "112", "VOICE_IN"),
        ("2026-10-14T11:02:15", "+05:30", "+91-90000-00002", "+91-90000-00001", "85", "VOICE_OUT"),
        # Missing timezone header to test AMBIGUOUS_TZ
        ("2026-10-14 05:37:00", "", "+91-90000-00099", "+91-90000-00001", "44", "VOICE_IN"),
        # Four calls during the 6-hour WhatsApp silence window preceding the INR 80,000 transfer
        ("2026-10-14T11:12:00", "+05:30", "+91-90000-00099", "+91-90000-00001", "120", "VOICE_IN"),
        ("2026-10-14T11:24:30", "+05:30", "+91-90000-00099", "+91-90000-00001", "145", "VOICE_IN"),
        ("2026-10-14T11:36:10", "+05:30", "+91-90000-00001", "+91-90000-00099", "95", "VOICE_OUT"),
        ("2026-10-14T11:48:05", "+05:30", "+91-90000-00099", "+91-90000-00001", "180", "VOICE_IN"),
        ("2026-10-14T17:18:00", "+05:30", "+91-90000-00001", "+91-90000-00003", "64", "VOICE_OUT"),
    ]
    with (out_dir / "telecom_cdr.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["call_timestamp", "timezone", "calling_party", "called_party", "duration_sec", "call_type"])
        w.writerows(rows)


def _write_whatsapp_chat(out_dir: Path) -> None:
    lines = [
        "14/10/2026, 10:15 am - Victim_Syn: Good morning, received SMS about KYC hold.",
        "14/10/2026, 10:18 am - Suspect_Syn: Ji sir, verification desk se bol raha hoon.",
        "14/10/2026, 10:22 am - Suspect_Syn: Case ID SYN-2026-881 hai, confidential rakhiye.",
        "14/10/2026, 10:35 am - Victim_Syn: Kya process hai clear karne ka?",
        "14/10/2026, 10:42 am - Suspect_Syn: Test verification transfer karna hoga refund ke liye.",
        "14/10/2026, 10:49 am - Victim_Syn: Theek hai, UPI app open kar raha hoon.",
        "14/10/2026, 10:55 am - Suspect_Syn: Send screenshot once done.",
        "14/10/2026, 11:01 am - Victim_Syn: Network slow hai, retry kar raha hoon.",
        "14/10/2026, 11:05 am - Suspect_Syn: Sir ₹45,000 bhej diya hai UTR4288109921 check kar lijiye",
        "14/10/2026, 11:06 am - Victim_Syn: Checking receipt now.",
        "14/10/2026, 05:15 pm - Victim_Syn: Aapne abhi tak refund status update nahi kiya.",
        "14/10/2026, 05:17 pm - Suspect_Syn: Server queue mein hai sir, wait karo.",
        "14/10/2026, 05:20 pm - Suspect_Syn: Bhai 2 peti ka intezam kar diya hai shaam tak",
        "14/10/2026, 05:24 pm - Victim_Syn: Main cyber portal pe report kar raha hoon.",
        "14/10/2026, 05:26 pm - Suspect_Syn: Phone mat kaatna verification chal rahi hai.",
        "14/10/2026, 05:30 pm - Victim_Syn: Saving all chat screenshots now.",
    ]
    (out_dir / "whatsapp_chat.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def _write_forged_pdf(out_dir: Path) -> None:
    base_pdf = out_dir / "_tmp_base_receipt.pdf"
    final_pdf = out_dir / "receipt_forged_45k.pdf"

    c = canvas.Canvas(str(base_pdf), pagesize=A4)
    c.setFont("Helvetica-Bold", 16)
    c.drawString(72, 760, "SYNTHETIC UPI TRANSACTION RECEIPT")
    c.setFont("Helvetica", 12)
    c.drawString(72, 725, "Status: SUCCESS (ZERO-PII SAMPLE)")
    c.drawString(72, 700, "UTR Reference: UTR4288109921")
    c.drawString(72, 675, "Timestamp: 14-10-2026 11:05:00 IST")
    c.drawString(72, 650, "Beneficiary: SYN_REFUND_DESK")
    c.drawString(72, 625, "Amount Paid:")
    c.save()

    doc = fitz.open(str(base_pdf))
    page = doc[0]
    page.insert_text((160, 167), "INR 45,000.00", fontname="cobo", fontsize=13, color=(0.1, 0.1, 0.1))
    doc.set_metadata(
        {
            "title": "UPI Receipt UTR4288109921",
            "producer": "Canva PDF Editor 2.4 (Synthetic Tamper)",
            "creator": "Canva",
            "creationDate": "D:20261014110500+05'30'",
            "modDate": "D:20261017184200+05'30'",
        }
    )
    doc.save(str(final_pdf))
    doc.close()
    base_pdf.unlink(missing_ok=True)


def _write_benign_wa_image(out_dir: Path) -> None:
    img = Image.new("RGB", (720, 1280), color=(248, 250, 252))
    draw = ImageDraw.Draw(img)
    draw.rectangle([40, 80, 680, 220], fill=(21, 128, 61))
    font = ImageFont.load_default()
    draw.text((70, 130), "SYNTHETIC UPI PAYMENT SUCCESS", fill=(255, 255, 255), font=font)
    draw.rectangle([40, 260, 680, 640], outline=(203, 213, 225), width=2, fill=(255, 255, 255))
    lines = [
        "Amount: INR 80,000.00",
        "UTR Ref: UTR4288109988",
        "Date: 14 Oct 2026, 11:51 IST",
        "To: SYN_ESCROW_ACCT",
        "Note: Benign WA Re-encode Control",
    ]
    y = 300
    for ln in lines:
        draw.text((70, y), ln, fill=(30, 41, 59), font=font)
        y += 55
    img.save(str(out_dir / "IMG-20261014-WA0004.jpg"), format="JPEG", quality=72)


def _read_wav_pcm(wav_path: Path) -> Tuple[int, np.ndarray]:
    with wave.open(str(wav_path), "rb") as wf:
        fs = wf.getframerate()
        n = wf.getnframes()
        pcm = np.frombuffer(wf.readframes(n), dtype=np.int16)
    return fs, pcm


def _write_wav_pcm(wav_path: Path, fs: int, pcm: np.ndarray) -> None:
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(fs)
        wf.writeframes(pcm.astype(np.int16).tobytes())


def _prepare_real_whu_enf_artifacts(out_dir: Path) -> dict:
    """Use real MIT-licensed ENF-WHU-Dataset 003.wav, 003_ref.wav, and H0/01.wav (offline-first)."""
    bundled_dir = ROOT.parent / "frontend" / "public" / "case_data"
    if not (REAL_ENF_DIR / "H1" / "003.wav").exists() and (bundled_dir / "real_whu_spliced_call.wav").exists():
        import shutil
        for fname in ("real_grid_ref_whu.csv", "real_whu_spliced_call.wav", "real_whu_h0_no_enf.wav"):
            shutil.copy2(bundled_dir / fname, out_dir / fname)
        return {
            "source_repo": "ghua-ac/ENF-WHU-Dataset (MIT License)",
            "real_audio_h1": "H1/003.wav",
            "real_mains_ref": "H1_ref/003_ref.wav",
            "real_negative_h0": "H0/01.wav",
            "t1_sec_in_003": 45,
            "t2_sec_in_003": 455,
            "true_ref_offset_sec": 41,
        }

    if not (REAL_ENF_DIR / "H1" / "003.wav").exists():
        fetch_all(REAL_ENF_DIR)

    ref_wav = REAL_ENF_DIR / "H1_ref" / "003_ref.wav"
    h1_wav = REAL_ENF_DIR / "H1" / "003.wav"
    h0_wav = REAL_ENF_DIR / "H0" / "01.wav"

    # 1. Extract real 50 Hz mains reference trace from 003_ref.wav (645s duration)
    ref_times, ref_freqs = extract_reference_enf_from_wav(ref_wav)

    # Align grid start using known 4s physical logger lead between 003_ref.wav and 003.wav
    # so t1=45s inside 003.wav (ref t=41s) maps to 2026-10-14T11:12:00+05:30
    t1_sec = 45
    t2_sec = 455
    seg_len_sec = 90
    true_ref_offset = t1_sec - 4
    grid_start_dt = datetime(2026, 10, 14, 11, 12, 0, tzinfo=IST) - timedelta(seconds=true_ref_offset)

    with (out_dir / "real_grid_ref_whu.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["timestamp_ist", "grid_freq_hz", "source_dataset"])
        for t_center, freq in zip(ref_times, ref_freqs):
            ts_iso = (grid_start_dt + timedelta(seconds=float(t_center))).isoformat()
            w.writerow([ts_iso, f"{freq:.5f}", "ENF-WHU-Dataset/H1_ref/003_ref.wav"])

    # 2. Slice real 8000 Hz audio H1/003.wav: [45s..135s] + [455s..545s] -> real 180s metadata-stripped spliced WAV
    fs1, pcm1 = _read_wav_pcm(h1_wav)
    spliced_pcm = np.concatenate(
        [
            pcm1[t1_sec * fs1 : (t1_sec + seg_len_sec) * fs1],
            pcm1[t2_sec * fs1 : (t2_sec + seg_len_sec) * fs1],
        ]
    )
    _write_wav_pcm(out_dir / "real_whu_spliced_call.wav", fs1, spliced_pcm)

    # 3. Slice real 60s negative control from H0/01.wav (no mains ENF)
    fs0, pcm0 = _read_wav_pcm(h0_wav)
    _write_wav_pcm(out_dir / "real_whu_h0_no_enf.wav", fs0, pcm0[: 60 * fs0])

    return {
        "source_repo": "ghua-ac/ENF-WHU-Dataset (MIT License)",
        "real_audio_h1": "H1/003.wav",
        "real_mains_ref": "H1_ref/003_ref.wav",
        "real_negative_h0": "H0/01.wav",
        "t1_sec_in_003": t1_sec,
        "t2_sec_in_003": t2_sec,
        "true_ref_offset_sec": true_ref_offset,
        "expected_enf_true_start_iso": "2026-10-14T11:12:00+05:30",
        "expected_enf_splice_sec": float(seg_len_sec),
    }


def generate_case(out_dir: Path = DATA_DIR) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    # Remove any legacy synthetic audio/grid files if present
    for old_name in ("grid_frequency_log.csv", "call_extortion_stripped.wav", "clip_outdoor_noisy.wav"):
        (out_dir / old_name).unlink(missing_ok=True)

    _write_bank_statement(out_dir)
    _write_telecom_cdr(out_dir)
    _write_whatsapp_chat(out_dir)
    _write_forged_pdf(out_dir)
    _write_benign_wa_image(out_dir)
    enf_meta = _prepare_real_whu_enf_artifacts(out_dir)

    ground_truth = {
        "case_id": "CASE-SYN-001",
        "data_composition": "Hybrid: Real MIT-licensed ENF-WHU-Dataset audio/mains + Zero-PII synthetic financial/chat records",
        "expected_positive_findings": [
            "CONTRADICTION",
            "METADATA_TAMPER",
            "TIMELINE_GAP",
            "AMBIGUOUS_TZ",
            "ENF_TIMESTAMP_RECOVERED",
            "ENF_SPLICE_DETECTED",
            "CODED_SLANG_CLAIM",
        ],
        **enf_meta,
        "benign_controls": {
            "IMG-20261014-WA0004.jpg": "BENIGN_REENCODE_WARNING",
            "real_whu_h0_no_enf.wav": "ENF_LOW_SNR_INCONCLUSIVE",
        },
        "documented_limitations": [],
        "documented_scope_boundary": "Encrypted E2EE media blobs without exported text/audio require device extraction; coded slang ('2 peti') is surfaced as UNCERTAIN requiring human confirmation.",
    }
    (out_dir / "ground_truth.json").write_text(
        json.dumps(ground_truth, indent=2), encoding="utf-8"
    )
    return out_dir


if __name__ == "__main__":
    out = generate_case()
    print(f"Prepared Case-SYN-001 (with real ENF-WHU data) at: {out}")
