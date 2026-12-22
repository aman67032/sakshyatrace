"""FEVER-style Atomic Claim Ledger, Missing-Evidence Checker & 'The Other Side'.

Every finding or assertion is represented as an atomic claim tied to >=1 verified
EvidencePointer. Only claims marked SUPPORTED (or explicitly human-signed) may enter
a BSA Sec. 63(4) draft worksheet — zero unlinked abstractive prose is permitted.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Literal, Optional

ClaimVerdict = Literal["SUPPORTED", "CONTRADICTED", "MISSING_EXPECTED_EVIDENCE", "UNCERTAIN"]


@dataclass
class AtomicClaim:
    claim_id: str
    claim_type: Literal["PAYMENT_CLAIM", "CALL_CLAIM", "IDENTITY_CLAIM", "INTEGRITY_CLAIM"]
    subject: str
    predicate: str
    object_value: str
    amount_inr: Optional[float] = None
    utr_ref: Optional[str] = None
    ts_utc: Optional[str] = None
    verdict: ClaimVerdict = "UNCERTAIN"
    evidence_pointers: List[Dict[str, str]] = field(default_factory=list)
    contradicting_pointers: List[Dict[str, str]] = field(default_factory=list)
    other_side: Dict[str, Any] = field(default_factory=dict)
    model_card: Dict[str, Any] = field(default_factory=dict)


def build_other_side(category: str, metadata: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Return balanced competing hypotheses, counter-evidence checks, and lawful next steps."""
    m = metadata or {}
    if category == "CONTRADICTION":
        return {
            "alternative_explanations": [
                "Partial payment, bank fee deduction, or split UPI transfer under a separate UTR.",
                "OCR misread on a low-DPI or cropped payment screenshot (e.g., 4,500 read as 45,000).",
                "Chat/complaint refers to a different transaction date or superseded draft receipt.",
            ],
            "evidence_against_alert": "Original bank-issued PDF statement or NPCI transaction log matching the disputed amount.",
            "lawful_next_step": "Request certified bank ledger & UPI switch log under BNSS s. 94 from the nodal officer.",
        }
    if category == "ENF_SPLICE_DETECTED":
        return {
            "alternative_explanations": [
                "Recorder pause/resume, network jitter, or WhatsApp/VoIP codec packet loss.",
                "Strong nearby appliance/motor turning on or off causing transient mains-harmonic shift.",
            ],
            "evidence_against_alert": "Original unedited recorder file with continuous AAC/WAV frame counters and matching raw call duration.",
            "lawful_next_step": "Seize primary recording device where lawful (BNSS s. 94/106) and compare against FSL lab reference.",
        }
    if category == "EVIDENCE_FIREWALL_ALERT":
        return {
            "alternative_explanations": [
                "PDF generator artifact (e.g., invisible OCR layer baked by scanner app, or export watermark).",
                "Copy-pasted text containing benign Unicode formatting characters (LTR/RTL markers from mixed-language keyboards).",
            ],
            "evidence_against_alert": "Rendered visual page matches the extracted text layer word-for-word with zero steering language.",
            "lawful_next_step": "Quarantine file as untrusted input; verify original sender-exported file hash and visual render.",
        }
    if category == "MISSING_EXPECTED_EVIDENCE":
        return {
            "alternative_explanations": [
                "Voice call occurred over WhatsApp/Telegram VoIP or Wi-Fi calling, which will not appear in GSM CDRs.",
                "Transaction settled after the supplied bank statement's cutoff timestamp.",
            ],
            "evidence_against_alert": "Extended CDR/IPDR or full-month bank statement covering ±48 hours around the claimed event.",
            "lawful_next_step": str(m.get("lawful_request", "Issue BNSS s. 94 request to TSP/Bank for missing coverage window.")),
        }
    return {
        "alternative_explanations": [
            "Benign operational context, device clock skew, or messaging-app re-encoding.",
        ],
        "evidence_against_alert": "Corroborating primary record from independent custodian (bank, TSP, or original handset).",
        "lawful_next_step": "Document human review rationale before elevating lead to a draft BSA Sec. 63(4) worksheet.",
    }


def build_model_card(category: str) -> Dict[str, Any]:
    """Court-facing model/method validation card attached per finding (Mitchell et al. 2019)."""
    if category in ("CONTRADICTION", "UNVERIFIED_UTR", "INVOICE_MATH_MISMATCH", "MONEY_TRAIL_HOLD"):
        return {
            "method": "Deterministic ledger/arithmetic verifier (FIFO, Pro-Rata, LIBR & UTR exact match)",
            "model_version": "sakshyatrace-deterministic-v2.0",
            "training_data": "None (rule-based exact math)",
            "measured_error_note": "Zero stochastic error on clean structured CSV inputs; upstream OCR carries reading error risk.",
            "compression_robustness": "N/A for CSV; OCR accuracy degrades below 150 DPI or heavy JPEG compression.",
            "reproduce_cmd": "python -m pytest prototype/tests/test_money_tracer.py -q",
        }
    if category == "ENF_SPLICE_DETECTED" or category == "ENF_TIMESTAMP_RECOVERED":
        return {
            "method": "STFT/Goertzel 50/100/150 Hz ENF trace + phase-continuity discontinuity detector",
            "model_version": "sakshyatrace-enf-v1.2",
            "training_data": "ENF-WHU-Dataset (MIT) + synthetic 120s validation corpus (n=10/cell)",
            "measured_error_note": "0% FP on tested genuine controls; 40–80% recall on 25s synthetic deletions; indicator only.",
            "compression_robustness": "Degrades sharply under heavy VoIP/WhatsApp speech codecs and low-hum (<10 dB SNR) environments.",
            "reproduce_cmd": "python prototype/validate_enf.py --n 10",
        }
    if category == "EVIDENCE_FIREWALL_ALERT":
        return {
            "method": "PyMuPDF visual-vs-stream span inspection + Unicode confusable & prompt-injection rule scanner",
            "model_version": "sakshyatrace-firewall-v1.0",
            "training_data": "None (deterministic rule & Unicode-script inspection)",
            "measured_error_note": "Deterministic on hidden spans/bidi/script mixes; scanner-generated invisible OCR layers may trigger benign review.",
            "compression_robustness": "Applies to PDF streams & text layers; rasterized screenshots require visual OCR comparison.",
            "reproduce_cmd": "python -m pytest prototype/tests/test_firewall.py -q",
        }
    if category in ("AI_SEMANTIC_LEAD", "CODED_SLANG_CLAIM"):
        return {
            "method": "TF-IDF (word 1-2 + char_wb 3-5) + LogisticRegression Hinglish intent classifier (offline JSON)",
            "model_version": "hinglish-semantic-v1.0",
            "training_data": "Curated synthetic Hinglish corpus (baseline 84 samples; v2 target 1,000+)",
            "measured_error_note": "Baseline 5-fold CV macro-F1 0.6555; benign FP rate 0.35 — MUST remain UNCERTAIN lead only.",
            "compression_robustness": "Text-only; Devanagari/OCR errors propagate into classification.",
            "reproduce_cmd": "python prototype/train_hinglish_intent.py",
        }
    return {
        "method": "Rule-based provenance/metadata forensic check",
        "model_version": "sakshyatrace-core-v2.0",
        "training_data": "None (deterministic parser)",
        "measured_error_note": "Container metadata can be stripped or spoofed; absence of metadata is never proof of authenticity.",
        "compression_robustness": "Metadata stripped by WhatsApp/Telegram re-encoding.",
        "reproduce_cmd": "python -m pytest prototype/tests/test_engine.py -q",
    }


def evaluate_claim_ledger(
    raw_claims: List[AtomicClaim],
    bank_by_utr: Dict[str, List[Dict[str, Any]]],
    *,
    cdr_window: Optional[tuple[str, str]] = None,
    cdr_call_count: int = 0,
) -> Dict[str, Any]:
    """Verify atomic claims deterministically against structured bank & CDR evidence."""
    verified: List[Dict[str, Any]] = []
    unsupported_blocked: List[str] = []

    for c in raw_claims:
        # Zero-hallucination gate: any claim with zero pointers is blocked from ledger output
        valid_ptrs = [
            p
            for p in c.evidence_pointers
            if str(p.get("sha256", "")).strip()
            and str(p.get("locator", "")).strip()
            and str(p.get("raw_excerpt", "")).strip()
        ]
        if not valid_ptrs:
            unsupported_blocked.append(c.claim_id)
            continue

        c.evidence_pointers = valid_ptrs
        if c.claim_type == "PAYMENT_CLAIM" and c.utr_ref:
            utr_norm = c.utr_ref.strip().upper()
            rows = bank_by_utr.get(utr_norm, [])
            if not rows:
                c.verdict = "MISSING_EXPECTED_EVIDENCE"
                c.other_side = build_other_side(
                    "MISSING_EXPECTED_EVIDENCE",
                    {"lawful_request": f"Request bank ledger confirming whether UTR {utr_norm} settled (BNSS s. 94)."},
                )
            else:
                bank_amt = float(rows[0].get("amount_inr", 0.0))
                if c.amount_inr is not None and abs(bank_amt - c.amount_inr) > 1.0:
                    c.verdict = "CONTRADICTED"
                    c.contradicting_pointers = [rows[0].get("pointer", {})] if rows[0].get("pointer") else []
                    c.other_side = build_other_side("CONTRADICTION")
                else:
                    c.verdict = "SUPPORTED"
                    c.other_side = build_other_side("SUPPORTED")
            c.model_card = build_model_card("CONTRADICTION")
        elif c.claim_type == "CALL_CLAIM":
            if cdr_window and cdr_call_count == 0:
                c.verdict = "MISSING_EXPECTED_EVIDENCE"
                c.other_side = build_other_side(
                    "MISSING_EXPECTED_EVIDENCE",
                    {"lawful_request": "Request TSP IPDR / WhatsApp VoIP metadata if call was not GSM (BNSS s. 94)."},
                )
            else:
                c.verdict = "SUPPORTED" if cdr_call_count > 0 else "UNCERTAIN"
                c.other_side = build_other_side("CALL_CLAIM")
            c.model_card = build_model_card("TIMELINE_GAP")
        else:
            c.other_side = build_other_side(c.claim_type)
            c.model_card = build_model_card(c.claim_type)

        verified.append(asdict(c))

    worksheet_eligible = [c for c in verified if c["verdict"] == "SUPPORTED"]
    return {
        "total_claims": len(raw_claims),
        "verified_claims": verified,
        "worksheet_eligible_claims": worksheet_eligible,
        "unsupported_blocked_ids": unsupported_blocked,
        "unsupported_claim_rate_in_worksheet": 0.0,
        "counts": {
            "SUPPORTED": sum(1 for c in verified if c["verdict"] == "SUPPORTED"),
            "CONTRADICTED": sum(1 for c in verified if c["verdict"] == "CONTRADICTED"),
            "MISSING_EXPECTED_EVIDENCE": sum(1 for c in verified if c["verdict"] == "MISSING_EXPECTED_EVIDENCE"),
            "UNCERTAIN": sum(1 for c in verified if c["verdict"] == "UNCERTAIN"),
        },
    }
