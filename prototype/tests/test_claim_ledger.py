"""Tests for FEVER-style Claim Ledger, contradiction checks, and zero-unsupported-claim gating."""

from __future__ import annotations

import sys
from pathlib import Path

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from claim_ledger import AtomicClaim, evaluate_claim_ledger


def test_claim_ledger_verdicts_and_zero_unsupported_gate() -> None:
    ptr_chat = {
        "file_id": "F-CHAT",
        "original_name": "whatsapp.txt",
        "sha256": "abc123",
        "locator": "line:9",
        "raw_excerpt": "Sent INR 45,000 via UTR42990123",
    }
    ptr_bank = {
        "file_id": "F-BANK",
        "original_name": "bank.csv",
        "sha256": "def456",
        "locator": "row:4",
        "raw_excerpt": "UTR42990123,4500.00",
    }
    claims = [
        AtomicClaim(
            claim_id="CLM-1",
            claim_type="PAYMENT_CLAIM",
            subject="victim",
            predicate="paid",
            object_value="suspect",
            amount_inr=45000.0,
            utr_ref="UTR42990123",
            evidence_pointers=[ptr_chat],
        ),
        AtomicClaim(
            claim_id="CLM-2",
            claim_type="PAYMENT_CLAIM",
            subject="victim",
            predicate="paid",
            object_value="suspect",
            amount_inr=4500.0,
            utr_ref="UTR42990123",
            evidence_pointers=[ptr_bank],
        ),
        AtomicClaim(
            claim_id="CLM-3",
            claim_type="PAYMENT_CLAIM",
            subject="victim",
            predicate="paid",
            object_value="unknown",
            amount_inr=12000.0,
            utr_ref="UTR99999999",
            evidence_pointers=[ptr_chat],
        ),
        AtomicClaim(
            claim_id="CLM-UNSUPPORTED",
            claim_type="PAYMENT_CLAIM",
            subject="llm",
            predicate="hallucinated",
            object_value="nobody",
            evidence_pointers=[],
        ),
        AtomicClaim(
            claim_id="CLM-CALL-MISSING",
            claim_type="CALL_CLAIM",
            subject="suspect",
            predicate="called",
            object_value="victim",
            evidence_pointers=[ptr_chat],
        ),
    ]

    res = evaluate_claim_ledger(
        claims,
        {"UTR42990123": [{"amount_inr": 4500.0, "pointer": ptr_bank}]},
        cdr_window=("2026-10-14T09:00:00Z", "2026-10-14T18:00:00Z"),
        cdr_call_count=0,
    )

    assert res["unsupported_blocked_ids"] == ["CLM-UNSUPPORTED"]
    assert res["unsupported_claim_rate_in_worksheet"] == 0.0
    assert res["counts"]["CONTRADICTED"] == 1
    assert res["counts"]["SUPPORTED"] == 1
    assert res["counts"]["MISSING_EXPECTED_EVIDENCE"] == 2
    assert len(res["worksheet_eligible_claims"]) == 1
    assert res["worksheet_eligible_claims"][0]["claim_id"] == "CLM-2"
