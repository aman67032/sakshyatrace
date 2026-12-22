"""Unit tests for offline faster-whisper sensitive-disclosure & normalization logic."""
from __future__ import annotations

import sys
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
if str(PROTOTYPE) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE))

from audio_asr import detect_sensitive_disclosures, normalize_spoken_digits, redact_sensitive_text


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
        assert redact_sensitive_text(line) == line


def test_redact_sensitive_text_masks_spoken_and_numeric_secrets() -> None:
    masked_pin = redact_sensitive_text("My UPI PIN is four, eight, two, nine right now")
    assert "4829" not in masked_pin
    assert "four" not in masked_pin.lower()
    assert "••••" in masked_pin

    masked_otp = redact_sensitive_text("Sir your OTP is 987654 share fast")
    assert "987654" not in masked_otp
    assert "••••••" in masked_otp

    masked_cvv = redact_sensitive_text("CVV is 321 on the back")
    assert "321" not in masked_cvv
    assert "••••" in masked_cvv


def test_devanagari_and_flexible_hinglish_disclosures() -> None:
    hi_pin = detect_sensitive_disclosures("मेरा पिन चार आठ दो नौ है", 2.0, 5.0)
    assert len(hi_pin) == 1
    assert hi_pin[0]["disclosure_type"] == "PIN_DISCLOSURE"
    assert "4829" not in hi_pin[0]["redacted_excerpt"]

    hi_otp = detect_sensitive_disclosures("ओ टी पी आया है 5 6 7 8 9 0", 6.0, 10.0)
    assert len(hi_otp) == 1
    assert hi_otp[0]["disclosure_type"] == "OTP_DISCLOSURE"
    assert "567890" not in hi_otp[0]["redacted_excerpt"]

    rev_pin = detect_sensitive_disclosures("4829 mera UPI PIN hai", 11.0, 14.0)
    assert len(rev_pin) == 1
    assert rev_pin[0]["disclosure_type"] == "PIN_DISCLOSURE"

    phonetic_pen = detect_sensitive_disclosures("Random pen type 311001", 2.0, 6.0)
    assert len(phonetic_pen) == 1
    assert phonetic_pen[0]["disclosure_type"] == "PIN_DISCLOSURE"
    assert "311001" not in phonetic_pen[0]["redacted_excerpt"]
    assert detect_sensitive_disclosures("Please hand me a blue pen", 0.0, 2.0) == []
