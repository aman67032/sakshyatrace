"""Optional offline Speech-to-Text (faster-whisper 'base') & Sensitive-Disclosure Scanner.

Strictly additive to SakshyaTrace's offline Python FSL engine (`prototype/`):
  - Runs 100% locally using CTranslate2 `int8` (CPU) or `float16` (CUDA).
  - Detects spoken PIN / OTP / CVV / password disclosures with exact audio timestamps.
  - Masks disclosed digits (`••••`) in excerpts so reports never leak real credentials.
  - Optionally scores transcript segments against `hinglish_semantic_model.json` (v2).
  - Zero impact on Vercel serverless or core ENF STFT when `faster-whisper` is absent.

Forensic guardrail: ASR output is DECISION_SUPPORT_ONLY (UNCERTAIN lead) — speech
recognition can mishear accented digits; always verify against the original audio.
"""
from __future__ import annotations

import json
import math
import os
import re
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

ROOT_DIR = Path(__file__).resolve().parents[1]
SEMANTIC_MODEL_PATH = ROOT_DIR / "frontend" / "src" / "data" / "hinglish_semantic_model.json"

_MODEL_CACHE: Dict[str, Any] = {}
_SEMANTIC_CACHE: Optional[Dict[str, Any]] = None

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

SPOKEN_DIGITS: Dict[str, str] = {
    "zero": "0",
    "oh": "0",
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "shunya": "0",
    "ek": "1",
    "do": "2",
    "teen": "3",
    "char": "4",
    "chaar": "4",
    "paanch": "5",
    "panch": "5",
    "chhe": "6",
    "saat": "7",
    "aath": "8",
    "nau": "9",
    # Devanagari spoken digits
    "शून्य": "0",
    "जीरो": "0",
    "एक": "1",
    "दो": "2",
    "तीन": "3",
    "चार": "4",
    "पांच": "5",
    "पाँच": "5",
    "छह": "6",
    "छः": "6",
    "छे": "6",
    "सात": "7",
    "आठ": "8",
    "नौ": "9",
}

# Normalize Devanagari & spaced/dotted acronyms into canonical tokens before matching
_KEYWORD_NORMALIZERS: List[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bo\.?\s*t\.?\s*p\.?\b", re.IGNORECASE), "otp"),
    (re.compile(r"\bc\.?\s*v\.?\s*[vc]\.?\b", re.IGNORECASE), "cvv"),
    (re.compile(r"\bp\.?\s*i\.?\s*n\.?\b", re.IGNORECASE), "pin"),
    (re.compile(r"ओ\.?\s*टी\.?\s*पी\.?"), "otp"),
    (re.compile(r"सी\.?\s*वी\.?\s*वी\.?"), "cvv"),
    (re.compile(r"पिन"), "pin"),
    (re.compile(r"पासवर्ड|पासकोड"), "password"),
]

# Flexible gap (up to 32 chars of non-digit filler words like "aaya hai", "note karo", "batao")
_GAP = r"[^0-9]{0,32}?"

SENSITIVE_PATTERNS: List[tuple[str, str, re.Pattern[str]]] = [
    (
        "PIN_DISCLOSURE",
        "PIN",
        re.compile(
            rf"\b(?:upi\s*|atm\s*|dummy\s*|temporary\s*|debit\s*|card\s*)?pin(?:\s+number|\s+code)?{_GAP}([0-9][0-9\s,\-\.]{{2,12}}[0-9])\b",
            re.IGNORECASE,
        ),
    ),
    (
        "PIN_DISCLOSURE",
        "PIN",
        re.compile(
            rf"\b([0-9][0-9\s,\-]{{2,10}}[0-9])\s+(?:is\s+my\s+|mera\s+|hai\s+mera\s+|is\s+the\s+)?(?:upi\s*|atm\s*)?pin\b",
            re.IGNORECASE,
        ),
    ),
    (
        "OTP_DISCLOSURE",
        "OTP",
        re.compile(
            rf"\b(?:otp|one\s+time\s+password|verification\s+code)(?:\s+number)?{_GAP}([0-9][0-9\s,\-\.]{{2,14}}[0-9])\b",
            re.IGNORECASE,
        ),
    ),
    (
        "OTP_DISCLOSURE",
        "OTP",
        re.compile(
            rf"\b([0-9][0-9\s,\-]{{2,12}}[0-9])\s+(?:is\s+my\s+|mera\s+|hai\s+mera\s+|is\s+the\s+)?otp\b",
            re.IGNORECASE,
        ),
    ),
    (
        "CVV_DISCLOSURE",
        "CVV",
        re.compile(
            rf"\b(?:cvv|cvc|security\s+code)(?:\s+number)?{_GAP}([0-9][0-9\s,\-\.]{{1,7}}[0-9])\b",
            re.IGNORECASE,
        ),
    ),
    (
        "PASSWORD_DISCLOSURE",
        "PASSWORD",
        re.compile(
            r"\b(?:password|passcode)\s+(?:is|hai|:|-)\s*([A-Za-z0-9@#$_!\-]{4,24})\b",
            re.IGNORECASE,
        ),
    ),
]

DEVANAGARI_SCAM_RULES: List[tuple[str, re.Pattern[str]]] = [
    ("AUTHORITY_IMPERSONATION", re.compile(r"डिजिटल\s*अरेस्ट|सीबीआई|पुलिस|अरेस्ट\s*वारंट|आरबीआई|इनकम\s*टैक्स|कस्टम")),
    ("URGENT_PAYMENT_PRESSURE", re.compile(r"अकाउंट\s*फ्रीज|खाता\s*बंद|तुरंत\s*पैसे|ट्रांसफर\s*करो|ट्रांसफर\s*करें|ब्लॉक\s*हो\s*जाएगा")),
    ("CREDENTIAL_HARVESTING", re.compile(r"ओटीपी\s*बता|पिन\s*बता|सीवीवी\s*बता|स्क्रीन\s*शेयर|एनीडेस्क")),
]


def is_asr_available() -> bool:
    """Return True if `faster_whisper` is importable in this Python environment."""
    try:
        import faster_whisper  # noqa: F401

        return True
    except ImportError:
        return False


def normalize_spoken_digits(text: str) -> str:
    """Convert Devanagari numerals, spoken digit words (English/Hindi), and spaced acronyms."""
    s = text.translate(DEVANAGARI_DIGITS)
    for pat, repl in _KEYWORD_NORMALIZERS:
        s = pat.sub(repl, s)
    tokens = re.findall(r"[\w\u0900-\u097F]+|[^\s\w\u0900-\u097F]+", s)
    out: List[str] = []
    for tok in tokens:
        low = tok.lower()
        if low in SPOKEN_DIGITS:
            out.append(SPOKEN_DIGITS[low])
        else:
            out.append(tok)
    joined = " ".join(out)
    # Collapse separators like "4 , 8 , 2 , 9" or "4 8 2 9" into "4829"
    joined = re.sub(r"(?<=\d)[\s,\-\.]+(?=\d)", "", joined)
    return joined


def _mask_secret(raw_secret: str) -> str:
    digits = re.sub(r"[^A-Za-z0-9]", "", raw_secret)
    return "•" * max(4, min(len(digits), 12))


def redact_sensitive_text(text: str) -> str:
    """Mask any spoken PIN / OTP / CVV / password in transcript text; leave benign text untouched."""
    normalized = normalize_spoken_digits(text)
    redacted = normalized
    changed = False

    for dtype, _label, regex in SENSITIVE_PATTERNS:
        def _repl(m: re.Match[str], _dtype: str = dtype) -> str:
            nonlocal changed
            secret_raw = m.group(1)
            compact = re.sub(r"[^A-Za-z0-9]", "", secret_raw)
            if _dtype in ("PIN_DISCLOSURE", "OTP_DISCLOSURE") and not (4 <= len(compact) <= 8):
                return m.group(0)
            if _dtype == "CVV_DISCLOSURE" and not (3 <= len(compact) <= 4):
                return m.group(0)
            changed = True
            s0, s1 = m.span(1)
            base = m.start()
            full = m.group(0)
            return full[: s0 - base] + _mask_secret(secret_raw) + full[s1 - base :]

        redacted = regex.sub(_repl, redacted)

    return redacted if changed else text


def detect_sensitive_disclosures(text: str, start_sec: float = 0.0, end_sec: float = 0.0) -> List[Dict[str, Any]]:
    """Detect spoken PIN / OTP / CVV / password disclosures with redacted excerpts."""
    normalized = normalize_spoken_digits(text)
    hits: List[Dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()

    for dtype, label, regex in SENSITIVE_PATTERNS:
        for m in regex.finditer(normalized):
            secret_raw = m.group(1)
            compact = re.sub(r"[^A-Za-z0-9]", "", secret_raw)
            if dtype in ("PIN_DISCLOSURE", "OTP_DISCLOSURE") and not (4 <= len(compact) <= 8):
                continue
            if dtype == "CVV_DISCLOSURE" and not (3 <= len(compact) <= 4):
                continue
            key = (dtype, f"{int(start_sec)}:{compact}")
            if key in seen:
                continue
            seen.add(key)

            redacted = redact_sensitive_text(normalized)
            hits.append(
                {
                    "disclosure_type": dtype,
                    "label": label,
                    "start_sec": round(float(start_sec), 2),
                    "end_sec": round(float(end_sec), 2),
                    "locator": f"audio:sec_{start_sec:.1f}-{end_sec:.1f}",
                    "digit_count": len(compact),
                    "redacted_excerpt": redacted.strip()[:160],
                }
            )
    return hits


def _load_semantic_model() -> Optional[Dict[str, Any]]:
    global _SEMANTIC_CACHE
    if _SEMANTIC_CACHE is not None:
        return _SEMANTIC_CACHE
    if not SEMANTIC_MODEL_PATH.is_file():
        return None
    _SEMANTIC_CACHE = json.loads(SEMANTIC_MODEL_PATH.read_text(encoding="utf-8"))
    return _SEMANTIC_CACHE


def score_transcript_intent(text: str, min_prob: float = 0.48) -> Optional[Dict[str, Any]]:
    """Run offline Hinglish cyber-intent v2 model (plus Devanagari scam cues) on speech."""
    if not text.strip():
        return None
    for cls_name, pat in DEVANAGARI_SCAM_RULES:
        if pat.search(text):
            return {
                "predicted_class": cls_name,
                "probability": 0.85,
                "model_id": "sakshyatrace-devanagari-scam-cue-v1",
            }
    model = _load_semantic_model()
    if not model:
        return None
    tokens = re.findall(r"\b\w+\b", text.lower())
    if not tokens:
        return None

    word_vocab: Dict[str, int] = model["word_vocab"]
    word_idf: List[float] = model["word_idf"]
    char_vocab: Dict[str, int] = model["char_vocab"]
    char_idf: List[float] = model["char_idf"]

    def _l2_norm(counts: Dict[int, int], idf: List[float]) -> Dict[int, float]:
        weighted = {idx: (1.0 + math.log(cnt)) * idf[idx] for idx, cnt in counts.items()}
        norm = math.sqrt(sum(v * v for v in weighted.values()))
        if norm > 0:
            return {k: v / norm for k, v in weighted.items()}
        return {}

    wc: Dict[int, int] = {}
    for i, tok in enumerate(tokens):
        if tok in word_vocab:
            idx = word_vocab[tok]
            wc[idx] = wc.get(idx, 0) + 1
        if i + 1 < len(tokens):
            bi = f"{tok} {tokens[i + 1]}"
            if bi in word_vocab:
                idx = word_vocab[bi]
                wc[idx] = wc.get(idx, 0) + 1

    cc: Dict[int, int] = {}
    for tok in tokens:
        padded = f" {tok} "
        for n in (3, 4, 5):
            for i in range(0, len(padded) - n + 1):
                ng = padded[i : i + n]
                if ng in char_vocab:
                    idx = char_vocab[ng]
                    cc[idx] = cc.get(idx, 0) + 1

    wv = _l2_norm(wc, word_idf)
    cv = _l2_norm(cc, char_idf)
    char_offset = int(model["char_offset"])
    classes: List[str] = model["classes"]

    logits: List[float] = []
    for c_idx in range(len(classes)):
        row = model["coef"][c_idx]
        s = float(model["intercept"][c_idx])
        for k, v in wv.items():
            s += row[k] * v
        for k, v in cv.items():
            s += row[char_offset + k] * v
        logits.append(s)

    m = max(logits)
    exps = [math.exp(x - m) for x in logits]
    denom = sum(exps) or 1.0
    probs = [e / denom for e in exps]
    best_idx = max(range(len(probs)), key=lambda i: probs[i])
    best_cls = classes[best_idx]
    best_prob = probs[best_idx]

    if best_cls == "BENIGN_CHAT" or best_prob < min_prob:
        return None
    return {
        "predicted_class": best_cls,
        "probability": round(best_prob, 4),
        "model_id": model["model_id"],
    }


def _get_whisper_model(model_size: str = "base") -> Any:
    cache_key = model_size
    if cache_key in _MODEL_CACHE:
        return _MODEL_CACHE[cache_key]

    from faster_whisper import WhisperModel

    download_root = os.environ.get(
        "SAKSHYA_WHISPER_DIR",
        str(ROOT_DIR / "prototype" / "models" / "faster_whisper"),
    )
    Path(download_root).mkdir(parents=True, exist_ok=True)
    device = os.environ.get("SAKSHYA_WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get(
        "SAKSHYA_WHISPER_COMPUTE",
        "int8" if device == "cpu" else "float16",
    )
    model = WhisperModel(
        model_size,
        device=device,
        compute_type=compute_type,
        download_root=download_root,
    )
    _MODEL_CACHE[cache_key] = model
    return model


def _load_wav_16k_float32(wav_path: Path) -> Optional[np.ndarray]:
    """Decode standard 16-bit PCM WAV directly to 16 kHz mono float32 (bypasses PyAV)."""
    if wav_path.suffix.lower() != ".wav":
        return None
    with wave.open(str(wav_path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        fs = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    if sw != 2:
        return None
    audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        audio = audio.reshape(-1, ch).mean(axis=1)
    if fs != 16000 and len(audio) > 0:
        from scipy.signal import resample_poly

        g = math.gcd(16000, fs)
        audio = resample_poly(audio, 16000 // g, fs // g).astype(np.float32)
    return audio


def _prepare_clean_speech_wav(media_path: Path) -> Optional[np.ndarray]:
    """Extract 16 kHz mono float32 speech with highpass + loudnorm via FFmpeg (handles quiet MP4/WAV/M4A)."""
    import shutil
    import subprocess
    import tempfile

    if shutil.which("ffmpeg"):
        with tempfile.TemporaryDirectory() as td:
            out_wav = Path(td) / "clean_16k.wav"
            cmd = [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(media_path),
                "-vn",
                "-af",
                "highpass=f=100,loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-sample_fmt",
                "s16",
                str(out_wav),
            ]
            proc = subprocess.run(cmd, capture_output=True)
            if proc.returncode == 0 and out_wav.exists():
                return _load_wav_16k_float32(out_wav)
    return _load_wav_16k_float32(media_path)


def transcribe_and_scan_audio(
    wav_path: Path,
    model_size: Optional[str] = None,
    language: Optional[str] = None,
) -> Dict[str, Any]:
    """Transcribe local audio/video offline with faster-whisper and scan for sensitive disclosures."""
    resolved_size = model_size or os.environ.get("SAKSHYA_WHISPER_MODEL", "small")
    if not is_asr_available():
        return {
            "available": False,
            "model_size": resolved_size,
            "error": "faster-whisper is not installed in this Python environment.",
            "segments": [],
            "disclosures": [],
            "intent_leads": [],
        }

    model = _get_whisper_model(resolved_size)
    wav_arr = _prepare_clean_speech_wav(wav_path)
    audio_input: Any = wav_arr if wav_arr is not None else str(wav_path)
    segments_gen, info = model.transcribe(
        audio_input,
        language=language,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )

    segments: List[Dict[str, Any]] = []
    disclosures: List[Dict[str, Any]] = []
    intent_leads: List[Dict[str, Any]] = []

    def _consume_segments(gen: Any) -> None:
        for seg in gen:
            txt = (seg.text or "").strip()
            if not txt:
                continue
            start_s = round(float(seg.start), 2)
            end_s = round(float(seg.end), 2)
            safe_txt = redact_sensitive_text(txt)
            segments.append(
                {
                    "start_sec": start_s,
                    "end_sec": end_s,
                    "text": safe_txt,
                }
            )
            disclosures.extend(detect_sensitive_disclosures(txt, start_s, end_s))
            intent = score_transcript_intent(txt)
            if intent:
                intent_leads.append(
                    {
                        "start_sec": start_s,
                        "end_sec": end_s,
                        "locator": f"audio:sec_{start_s:.1f}-{end_s:.1f}",
                        "text": safe_txt[:160],
                        **intent,
                    }
                )

    _consume_segments(segments_gen)

    # If Hindi/Urdu detected and primary pass missed disclosures/intent, run translate->English pass
    det_lang = getattr(info, "language", None)
    if det_lang in ("hi", "ur") and not disclosures and not intent_leads:
        en_gen, _ = model.transcribe(
            audio_input,
            language=det_lang,
            task="translate",
            vad_filter=True,
            beam_size=5,
            condition_on_previous_text=False,
        )
        for seg in en_gen:
            txt = (seg.text or "").strip()
            if not txt:
                continue
            start_s = round(float(seg.start), 2)
            end_s = round(float(seg.end), 2)
            safe_txt = redact_sensitive_text(txt)
            disclosures.extend(detect_sensitive_disclosures(txt, start_s, end_s))
            intent = score_transcript_intent(txt)
            if intent:
                intent_leads.append(
                    {
                        "start_sec": start_s,
                        "end_sec": end_s,
                        "locator": f"audio:sec_{start_s:.1f}-{end_s:.1f}",
                        "text": safe_txt[:160],
                        **intent,
                    }
                )

    # Also scan rolling 2-segment window in case "my PIN is" and "4 8 2 9" split across segments
    for i in range(len(segments) - 1):
        combined = f"{segments[i]['text']} {segments[i + 1]['text']}"
        s_start = segments[i]["start_sec"]
        s_end = segments[i + 1]["end_sec"]
        split_hits = detect_sensitive_disclosures(combined, s_start, s_end)
        if split_hits:
            segments[i + 1]["text"] = re.sub(
                r"\b[0-9][0-9\s,\-]{2,12}[0-9]\b",
                lambda m: _mask_secret(m.group(0)),
                normalize_spoken_digits(segments[i + 1]["text"]),
            )
            for lead in intent_leads:
                if lead["start_sec"] == segments[i + 1]["start_sec"]:
                    lead["text"] = segments[i + 1]["text"][:160]
        for hit in split_hits:
            if not any(
                d["disclosure_type"] == hit["disclosure_type"]
                and d["digit_count"] == hit["digit_count"]
                and max(d["start_sec"], s_start) <= min(d["end_sec"], s_end)
                for d in disclosures
            ):
                disclosures.append(hit)

    return {
        "available": True,
        "model_size": resolved_size,
        "detected_language": det_lang,
        "language_probability": round(float(getattr(info, "language_probability", 0.0)), 3),
        "duration_sec": round(float(getattr(info, "duration", 0.0)), 2),
        "segments": segments,
        "disclosures": disclosures,
        "intent_leads": intent_leads,
        "forensic_guardrail": "DECISION_SUPPORT_ONLY — verify redacted timestamps against original audio.",
    }
