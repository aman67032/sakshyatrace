"""Hand-worked accounting ground-truth tests for Victim-Rupee Tracer (FIFO / Pro-Rata / LIBR)."""

from __future__ import annotations

import sys
from pathlib import Path

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from money_tracer import LedgerTx, trace_victim_funds


def test_commingled_account_three_conventions_exact_math() -> None:
    """
    Hand-worked ground truth on Account B:
      - Opening balance (clean): 50,000
      - T1: Victim A -> B, INR 50,000 (seed) -> total 100,000 (50k clean + 50k victim)
      - T2: B -> C, INR 60,000 (10 min later)
          * FIFO: consumes 50k clean + 10k victim -> B keeps 40,000 victim; C gets 10,000 victim
          * Pro-Rata (50% share): B sends 30,000 victim to C -> B keeps 20,000 victim
          * LIBR: clean 50k used first, 10k overflow from victim -> B keeps 40,000 victim; C gets 10,000
      - T3: B -> D, INR 20,000 (fan-out to 2nd recipient)
          * FIFO: B keeps 20,000 victim; D gets 20,000 victim
          * Pro-Rata (still 50% share of 40k): B keeps 10,000 victim; D gets 10,000 victim
          * LIBR: clean 0, overflow 20k -> B keeps 20,000 victim; D gets 20,000 victim
    """
    txs = [
        LedgerTx("t1", "UTRSEED001", "2026-10-14T10:00:00Z", "VICTIM_A", "MULE_B", 50_000.0),
        LedgerTx("t2", "UTRHOP002", "2026-10-14T10:10:00Z", "MULE_B", "ACCT_C", 60_000.0),
        LedgerTx("t3", "UTRHOP003", "2026-10-14T10:20:00Z", "MULE_B", "ACCT_D", 20_000.0),
    ]
    res = trace_victim_funds(
        txs,
        {"UTRSEED001"},
        opening_balances={"MULE_B": 50_000.0},
        available_statement_accounts={"VICTIM_A", "MULE_B"},
    )
    by_acct = {a["account_id"]: a for a in res["accounts"]}

    b = by_acct["MULE_B"]
    assert b["ending_balance_inr"] == 20_000.0
    assert b["fifo_remaining_inr"] == 20_000.0
    assert b["prorata_remaining_inr"] == 10_000.0
    assert b["libr_remaining_inr"] == 20_000.0
    assert b["suggested_lien_inr"] == 20_000.0
    assert any("Rapid pass-through" in r for r in b["risk_indicators"])
    assert any("Fan-out fragmentation" in r for r in b["risk_indicators"])
    assert any("pre-existing balance" in m for m in b["mitigating_indicators"])

    c = by_acct["ACCT_C"]
    assert c["fifo_remaining_inr"] == 10_000.0
    assert c["prorata_remaining_inr"] == 30_000.0
    assert c["libr_remaining_inr"] == 10_000.0
    assert c["statement_available"] is False

    # Missing statements for C and D must produce explicit trail halts
    halt_accts = {h["account_id"] for h in res["trail_halts"]}
    assert halt_accts == {"ACCT_C", "ACCT_D"}
    assert "DRAFT — PROPORTIONAL LIEN REQUEST" in res["draft_lien_notice"]


def test_victim_first_deposit_order_never_inverts_lien_range() -> None:
    """When victim money arrives before clean money, FIFO < Pro-Rata < LIBR; range must stay ordered."""
    txs = [
        LedgerTx("t1", "UTRSEED010", "2026-10-14T09:00:00Z", "VICTIM_A", "ACCT_B", 50_000.0),
        LedgerTx("t2", "UTRCLEAN11", "2026-10-14T09:05:00Z", "SALARY_X", "ACCT_B", 50_000.0),
        LedgerTx("t3", "UTROUT012", "2026-10-14T09:10:00Z", "ACCT_B", "ACCT_C", 50_000.0),
    ]
    res = trace_victim_funds(txs, {"UTRSEED010"})
    b = next(a for a in res["accounts"] if a["account_id"] == "ACCT_B")
    assert b["fifo_remaining_inr"] == 0.0
    assert b["prorata_remaining_inr"] == 25_000.0
    assert b["libr_remaining_inr"] == 50_000.0
    low, high = b["lien_range_inr"]
    assert low == 0.0 and high == 50_000.0
    assert low <= b["suggested_lien_inr"] <= high

