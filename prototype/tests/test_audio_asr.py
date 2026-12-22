"""Unit tests for offline faster-whisper sensitive-disclosure & normalization logic."""
from __future__ import annotations

import sys
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
if str(PROTOTYPE) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE))

from audio_asr import detect_sensitive_disclosures, normalize_spoken_digits


def test_normalize_spoken_english_and_hindi_digits() -> None:
    assert "4829" in normalize_spoken_digits("my pin is four, eight, two, nine")
    assert "9812" in normalize_spoken_digits("OTP nau aath ek do hai")


def test_detect_and_redact_pin_otp_cvv() -> None:
    pin_hits = detect_sensitive_disclosures("My temporary dummy PIN number is 4, 8, 2, 9.", 12.0, 16.5)
    assert len(pin_hits) == 1
    assert pin_hits[0]["disclosure_type"] == "PIN_DISCLOSURE"
    assert "4829" not in pin_hits[0]["redacted_excerpt"]
    assert "••••" in pin_hits[0]["redacted_excerpt"]
    assert pin_hits[0]["locator"] == "audio:sec_12.0-16.5"

    otp_hits = detect_sensitive_disclosures("Your OTP is 5 6 7 8 9 0 please do not share", 20.0, 24.0)
    assert len(otp_hits) == 1
    assert otp_hits[0]["disclosure_type"] == "OTP_DISCLOSURE"
    assert "567890" not in otp_hits[0]["redacted_excerpt"]

    cvv_hits = detect_sensitive_disclosures("CVV is 3 2 1 on back", 30.0, 32.0)
    assert len(cvv_hits) == 1
    assert cvv_hits[0]["disclosure_type"] == "CVV_DISCLOSURE"


def test_benign_general_talk_zero_false_positives() -> None:
    benign = [
        "Hello good morning, let us meet near the library at 5 PM for tea.",
        "I am leaving for college now and will finish the slides after lunch.",
        "Train ticket confirmed for coach B4 arriving at 9 30 am.",
        "Thanks a lot, I will call you back once I reach the office.",
    ]
    for line in benign:
        assert detect_sensitive_disclosures(line, 0.0, 5.0) == []
