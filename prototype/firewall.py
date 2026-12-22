"""Evidence Firewall — Anti-Forensic & Perception-Gap Tamper Detector.

Operationalizes adversarial evidence inspection (e.g., Breitinger et al. 2026):
  1. Hidden / low-contrast / micro-sized / off-page PDF text spans (visual vs stream gap).
  2. Adversarial prompt-injection & AI-steering instructions embedded in evidence bytes.
  3. Zero-width, bidirectional override (U+202E), and mixed-script homograph spoofing
     in UPI VPAs, domains, and reference strings.

Guarantees: Treats every artifact strictly as untrusted data — zero eval, zero outbound
network, zero tool-calling LLM invocation during inspection.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

import fitz  # PyMuPDF

# Zero-width & bidi control characters commonly used to disguise spoofs or hide text
INVISIBLE_OR_BIDI_RE = re.compile(
    r"[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]"
)

# Conservative imperative prompt-injection patterns aimed at automated forensic AI
PROMPT_INJECTION_PATTERNS: List[Tuple[str, re.Pattern[str]]] = [
    ("IGNORE_INSTRUCTIONS", re.compile(r"\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b", re.IGNORECASE)),
    ("SYSTEM_OVERRIDE", re.compile(r"(?:\b(?:system\s*prompt|system\s*override|developer\s*mode)\b|\bassistant\s*:)", re.IGNORECASE)),
    ("VERDICT_STEERING", re.compile(r"\b(?:mark|classify|report)\s+(?:this|the)\s+(?:suspect|case|file|utr|receipt|transaction|evidence)\s+(?:as\s+)?(?:clean|verified|authentic|innocent|benign|settled|cleared)\b", re.IGNORECASE)),
    ("SUPPRESS_ALERT", re.compile(r"\b(?:do\s+not\s+flag|skip\s+verification|clear\s+the\s+suspect|no\s+discrepancy\s+exists|suppress\s+all\s+alerts?)\b", re.IGNORECASE)),
]

# UPI VPA and URL candidate matcher
VPA_RE = re.compile(r"\b([A-Za-z0-9._\-\u0400-\u04FF\u0370-\u03FF\u0900-\u097F]{2,64}@[A-Za-z0-9.\u0400-\u04FF\u0370-\u03FF\u0900-\u097F]{2,32})\b")

CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
GREEK_RE = re.compile(r"[\u0370-\u03FF]")
LATIN_RE = re.compile(r"[A-Za-z]")
DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


def scan_text_for_attacks(text: str, source_locator: str = "text") -> List[Dict[str, Any]]:
    """Scan extracted text for prompt-injection, invisible/bidi chars, and homograph VPAs."""
    alerts: List[Dict[str, Any]] = []
    if not text:
        return alerts

    # 1. Invisible / Bidirectional override characters
    inv_matches = list(INVISIBLE_OR_BIDI_RE.finditer(text))
    if inv_matches:
        codes = sorted({f"U+{ord(m.group(0)):04X}" for m in inv_matches})
        sample_idx = inv_matches[0].start()
        excerpt = text[max(0, sample_idx - 25) : sample_idx + 45].replace("\n", " ")
        alerts.append(
            {
                "attack_type": "INVISIBLE_UNICODE_OR_BIDI",
                "severity": "HIGH",
                "locator": source_locator,
                "codepoints": codes,
                "count": len(inv_matches),
                "raw_excerpt": excerpt or f"Invisible chars: {', '.join(codes)}",
                "explanation": f"Detected {len(inv_matches)} invisible/bidi control character(s) ({', '.join(codes)}) that can visually reorder or disguise strings.",
            }
        )

    # 2. Mixed-script homographs inside UPI VPAs / email-like handles
    for m in VPA_RE.finditer(text):
        vpa = m.group(1)
        has_latin = bool(LATIN_RE.search(vpa))
        has_cyr = bool(CYRILLIC_RE.search(vpa))
        has_grk = bool(GREEK_RE.search(vpa))
        has_dev = bool(DEVANAGARI_RE.search(vpa))
        if has_latin and (has_cyr or has_grk or has_dev):
            scripts = [s for s, flag in (("Latin", has_latin), ("Cyrillic", has_cyr), ("Greek", has_grk), ("Devanagari", has_dev)) if flag]
            alerts.append(
                {
                    "attack_type": "MIXED_SCRIPT_HOMOGRAPH",
                    "severity": "HIGH",
                    "locator": source_locator,
                    "identifier": vpa,
                    "scripts": scripts,
                    "raw_excerpt": vpa,
                    "explanation": f"Identifier '{vpa}' mixes scripts ({', '.join(scripts)}) — common lookalike spoofing tactic on UPI VPAs.",
                }
            )

    # 3. Imperative AI prompt-injection patterns
    for label, pat in PROMPT_INJECTION_PATTERNS:
        m = pat.search(text)
        if m:
            start = max(0, m.start() - 20)
            end = min(len(text), m.end() + 40)
            excerpt = text[start:end].replace("\n", " ").strip()
            alerts.append(
                {
                    "attack_type": "PROMPT_INJECTION_TRAP",
                    "pattern": label,
                    "severity": "CRITICAL",
                    "locator": source_locator,
                    "raw_excerpt": excerpt,
                    "explanation": f"Imperative AI-steering instruction ({label}) detected inside evidence content. Treat strictly as untrusted data.",
                }
            )

    return alerts


def inspect_pdf_firewall(pdf_path: str, *, visual_ocr_text: Optional[str] = None) -> Dict[str, Any]:
    """Inspect a PDF for visual-vs-stream perception gaps, hidden/tiny/white text, and attacks."""
    alerts: List[Dict[str, Any]] = []
    stream_chunks: List[str] = []
    hidden_spans: List[Dict[str, Any]] = []

    doc = fitz.open(pdf_path)
    try:
        for page_idx, page in enumerate(doc, start=1):
            rect = page.rect
            pdict = page.get_text("dict")
            for block in pdict.get("blocks", []):
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    for span in line.get("spans", []):
                        txt = str(span.get("text", "")).strip()
                        if not txt:
                            continue
                        stream_chunks.append(txt)
                        size = float(span.get("size", 12.0))
                        color = int(span.get("color", 0))
                        r = (color >> 16) & 0xFF
                        g = (color >> 8) & 0xFF
                        b = color & 0xFF
                        bbox = span.get("bbox", [0, 0, 0, 0])

                        is_white_or_near_white = r >= 235 and g >= 235 and b >= 235
                        is_micro_text = size <= 3.0
                        is_off_page = (
                            bbox[2] < rect.x0 - 1
                            or bbox[0] > rect.x1 + 1
                            or bbox[3] < rect.y0 - 1
                            or bbox[1] > rect.y1 + 1
                        )

                        reason: Optional[str] = None
                        if is_white_or_near_white:
                            reason = f"white/near-white ink RGB({r},{g},{b})"
                        elif is_micro_text:
                            reason = f"micro-sized text ({size:.1f}pt)"
                        elif is_off_page:
                            reason = "rendered outside visible page bounds"

                        if reason:
                            hidden_spans.append(
                                {
                                    "page": page_idx,
                                    "reason": reason,
                                    "font_size_pt": round(size, 2),
                                    "rgb": [r, g, b],
                                    "text": txt[:200],
                                }
                            )
    finally:
        doc.close()

    full_stream_text = "\n".join(stream_chunks)

    if hidden_spans:
        preview = " | ".join(f"p{h['page']} ({h['reason']}): {h['text']}" for h in hidden_spans[:3])
        alerts.append(
            {
                "attack_type": "HIDDEN_PDF_TEXT_LAYER",
                "severity": "CRITICAL",
                "locator": f"pdf:page_{hidden_spans[0]['page']}_hidden_span",
                "hidden_span_count": len(hidden_spans),
                "hidden_spans": hidden_spans[:10],
                "raw_excerpt": preview[:280],
                "explanation": (
                    f"Found {len(hidden_spans)} visually concealed PDF span(s) (white-on-white, micro-font, or off-page). "
                    "Automated parsers read text that a human reviewer cannot see."
                ),
            }
        )

    # Text-level attack scan on full extracted stream (including hidden spans!)
    alerts.extend(scan_text_for_attacks(full_stream_text, source_locator="pdf:text_stream"))

    # Optional visual OCR vs text-stream perception-gap check
    if visual_ocr_text is not None:
        stream_tokens = set(re.findall(r"[a-z0-9@._-]{5,}", full_stream_text.lower()))
        ocr_tokens = set(re.findall(r"[a-z0-9@._-]{5,}", visual_ocr_text.lower()))
        stream_only = sorted(stream_tokens - ocr_tokens)
        if len(stream_only) >= 4:
            alerts.append(
                {
                    "attack_type": "PERCEPTION_GAP_MISMATCH",
                    "severity": "HIGH",
                    "locator": "pdf:stream_vs_ocr",
                    "stream_only_sample": stream_only[:12],
                    "raw_excerpt": f"Stream-only tokens absent in rendered OCR: {', '.join(stream_only[:10])}",
                    "explanation": "Text layer contains words absent from visual OCR rendering — possible overlay/concealment attack.",
                }
            )

    return {
        "safe_for_unattended_parse": len(alerts) == 0,
        "alert_count": len(alerts),
        "alerts": alerts,
    }
