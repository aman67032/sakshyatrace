"""Victim-Rupee Tracer & Proportional Lien Advisor.

Deterministic multi-hop transaction tracer implementing three legal commingled-fund
conventions side by side:
  1. FIFO (First-In, First-Out — Clayton's Case rule)
  2. Pro-Rata (pari passu proportional sharing across inflows)
  3. LIBR (Lowest Intermediate Balance Rule — Roscoe v. Winder cap)

Every account report cites the exact transaction rows/UTRs behind it, flags missing
statements where the trail halts, and presents balanced role indicators (never
binary "guilty" or "confirmed mule" labels).
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Set, Tuple


@dataclass
class LedgerTx:
    tx_id: str
    utr_ref: str
    ts_utc: str
    from_account: str
    to_account: str
    amount_inr: float
    source_file: str = ""
    source_locator: str = ""
    sha256: str = ""
    narration: str = ""


@dataclass
class AccountState:
    account_id: str
    opening_balance: float = 0.0
    total_balance: float = 0.0
    fifo_lots: Deque[List[Any]] = field(default_factory=deque)  # [amount, is_victim]
    prorata_victim: float = 0.0
    libr_victim: float = 0.0
    victim_received_fifo: float = 0.0
    victim_received_prorata: float = 0.0
    victim_received_libr: float = 0.0
    victim_forwarded_fifo: float = 0.0
    victim_forwarded_prorata: float = 0.0
    victim_forwarded_libr: float = 0.0
    inflow_count: int = 0
    outflow_count: int = 0
    first_in_ts: Optional[str] = None
    first_out_after_in_ts: Optional[str] = None
    distinct_out_recipients: Set[str] = field(default_factory=set)
    supporting_txs: List[Dict[str, Any]] = field(default_factory=list)


def _parse_ts(ts: str) -> datetime:
    cleaned = ts.strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return datetime(1970, 1, 1, tzinfo=timezone.utc)


def _fifo_victim_balance(lots: Deque[List[Any]]) -> float:
    return sum(amt for amt, is_v in lots if is_v)


def _consume_fifo(lots: Deque[List[Any]], debit: float) -> float:
    """Consume `debit` from oldest lots; return how much consumed was victim-tainted."""
    remaining = debit
    tainted_out = 0.0
    while remaining > 1e-9 and lots:
        head = lots[0]
        amt = float(head[0])
        is_v = bool(head[1])
        take = min(amt, remaining)
        if is_v:
            tainted_out += take
        head[0] = amt - take
        remaining -= take
        if head[0] <= 1e-9:
            lots.popleft()
    return tainted_out


def trace_victim_funds(
    transactions: List[LedgerTx],
    victim_seed_utrs: Set[str],
    *,
    opening_balances: Optional[Dict[str, float]] = None,
    available_statement_accounts: Optional[Set[str]] = None,
) -> Dict[str, Any]:
    """Trace victim funds across a time-ordered ledger under FIFO, Pro-Rata, and LIBR."""
    opening_balances = opening_balances or {}
    seed_upper = {u.strip().upper() for u in victim_seed_utrs if u.strip()}
    sorted_txs = sorted(transactions, key=lambda t: (_parse_ts(t.ts_utc), t.tx_id))

    accounts: Dict[str, AccountState] = {}

    def get_acct(acct_id: str) -> AccountState:
        key = acct_id.strip().upper() or "UNKNOWN"
        if key not in accounts:
            ob = float(opening_balances.get(acct_id, opening_balances.get(key, 0.0)))
            st = AccountState(account_id=key, opening_balance=ob, total_balance=ob)
            if ob > 1e-9:
                st.fifo_lots.append([ob, False])
            accounts[key] = st
        return accounts[key]

    # Infer which accounts have statement coverage if caller didn't pass an explicit set
    observed_senders = {t.from_account.strip().upper() for t in sorted_txs if t.from_account.strip()}
    covered_accounts = (
        {a.strip().upper() for a in available_statement_accounts}
        if available_statement_accounts is not None
        else observed_senders
    )

    hops: List[Dict[str, Any]] = []
    trail_halts: List[Dict[str, Any]] = []
    seed_matched_utrs: Set[str] = set()

    for tx in sorted_txs:
        amt = float(tx.amount_inr)
        if amt <= 0:
            continue
        utr_norm = tx.utr_ref.strip().upper()
        sender = get_acct(tx.from_account)
        receiver = get_acct(tx.to_account)
        is_seed = utr_norm in seed_upper

        if is_seed:
            seed_matched_utrs.add(utr_norm)
            tainted_fifo = amt
            tainted_prorata = amt
            tainted_libr = amt
        else:
            # Determine tainted outflow from sender under each convention
            tainted_fifo = _consume_fifo(sender.fifo_lots, amt)

            if sender.total_balance > 1e-9:
                ratio = max(0.0, min(1.0, sender.prorata_victim / sender.total_balance))
            else:
                ratio = 0.0
            tainted_prorata = min(sender.prorata_victim, amt * ratio)
            sender.prorata_victim = max(0.0, sender.prorata_victim - tainted_prorata)

            clean_avail = max(0.0, sender.total_balance - sender.libr_victim)
            overflow = max(0.0, amt - clean_avail)
            tainted_libr = min(sender.libr_victim, overflow)
            sender.libr_victim = max(0.0, sender.libr_victim - tainted_libr)

            sender.total_balance = max(0.0, sender.total_balance - amt)
            sender.libr_victim = min(sender.libr_victim, sender.total_balance)

            sender.victim_forwarded_fifo += tainted_fifo
            sender.victim_forwarded_prorata += tainted_prorata
            sender.victim_forwarded_libr += tainted_libr
            sender.outflow_count += 1
            if receiver.account_id != sender.account_id:
                sender.distinct_out_recipients.add(receiver.account_id)
                if sender.first_in_ts and sender.first_out_after_in_ts is None:
                    sender.first_out_after_in_ts = tx.ts_utc

        # Credit receiver with tainted vs clean portions
        receiver.total_balance += amt
        clean_fifo = max(0.0, amt - tainted_fifo)
        if tainted_fifo > 1e-9:
            receiver.fifo_lots.append([tainted_fifo, True])
        if clean_fifo > 1e-9:
            receiver.fifo_lots.append([clean_fifo, False])

        receiver.prorata_victim += tainted_prorata
        receiver.libr_victim += tainted_libr
        receiver.victim_received_fifo += tainted_fifo
        receiver.victim_received_prorata += tainted_prorata
        receiver.victim_received_libr += tainted_libr
        receiver.inflow_count += 1

        is_tainted_hop = max(tainted_fifo, tainted_prorata, tainted_libr) > 1e-6
        if is_tainted_hop:
            if receiver.first_in_ts is None:
                receiver.first_in_ts = tx.ts_utc
            tx_ref = {
                "tx_id": tx.tx_id,
                "utr_ref": utr_norm,
                "ts_utc": tx.ts_utc,
                "from_account": sender.account_id,
                "to_account": receiver.account_id,
                "amount_inr": round(amt, 2),
                "is_seed": is_seed,
                "fifo_tainted_inr": round(tainted_fifo, 2),
                "prorata_tainted_inr": round(tainted_prorata, 2),
                "libr_tainted_inr": round(tainted_libr, 2),
                "source_file": tx.source_file,
                "source_locator": tx.source_locator,
                "sha256": tx.sha256,
            }
            hops.append(tx_ref)
            receiver.supporting_txs.append(tx_ref)
            if not is_seed:
                sender.supporting_txs.append(tx_ref)

    # Build per-account lien table + balanced role indicators + trail halts
    account_reports: List[Dict[str, Any]] = []
    for acct_id, st in sorted(accounts.items()):
        fifo_bal = _fifo_victim_balance(st.fifo_lots)
        # Exclude pure origin victim accounts that only sent seed UTRs
        if st.inflow_count == 0 or max(st.victim_received_fifo, st.victim_received_prorata, st.victim_received_libr) <= 1e-6:
            continue

        capped_conventions = [
            min(st.total_balance, fifo_bal),
            min(st.total_balance, st.prorata_victim),
            min(st.total_balance, st.libr_victim),
        ]
        low_lien = min(capped_conventions)
        high_lien = max(capped_conventions)
        suggested_lien = min(st.total_balance, st.libr_victim)
        has_statement = acct_id in covered_accounts

        risk_indicators: List[str] = []
        mitigating_indicators: List[str] = []

        if st.first_in_ts and st.first_out_after_in_ts:
            delta_min = (_parse_ts(st.first_out_after_in_ts) - _parse_ts(st.first_in_ts)).total_seconds() / 60.0
            if 0 <= delta_min <= 30:
                risk_indicators.append(f"Rapid pass-through outflow ({delta_min:.1f} min after credit)")
        if len(st.distinct_out_recipients) >= 2:
            risk_indicators.append(
                f"Fan-out fragmentation to {len(st.distinct_out_recipients)} distinct downstream accounts"
            )
        if st.opening_balance >= 50_000:
            mitigating_indicators.append(
                f"Substantial pre-existing balance (INR {st.opening_balance:,.2f}) — possible unwitting recipient or merchant"
            )
        if st.outflow_count == 0 and has_statement:
            mitigating_indicators.append("No rapid onward transfer observed within statement window")
        if not has_statement:
            mitigating_indicators.append(
                "Outgoing statement for this account is missing from case file; onward flow unknown"
            )
            trail_halts.append(
                {
                    "account_id": acct_id,
                    "untraced_inflow_inr": round(max(st.victim_received_fifo, st.victim_received_prorata), 2),
                    "reason": f"Statement for account {acct_id} missing — trail halts here.",
                    "lawful_next_step": f"Issue BNSS s. 94 / 1930 NCRP notice to bank nodal officer for {acct_id} statement & KYC.",
                }
            )

        account_reports.append(
            {
                "account_id": acct_id,
                "statement_available": has_statement,
                "opening_balance_inr": round(st.opening_balance, 2),
                "ending_balance_inr": round(st.total_balance, 2),
                "fifo_remaining_inr": round(fifo_bal, 2),
                "prorata_remaining_inr": round(st.prorata_victim, 2),
                "libr_remaining_inr": round(st.libr_victim, 2),
                "suggested_lien_inr": round(suggested_lien, 2),
                "lien_range_inr": [round(low_lien, 2), round(high_lien, 2)],
                "risk_indicators": risk_indicators,
                "mitigating_indicators": mitigating_indicators,
                "role_note": "Investigative indicator only — never a guilt or confirmed-mule determination.",
                "supporting_utrs": sorted({t["utr_ref"] for t in st.supporting_txs}),
                "supporting_txs": st.supporting_txs,
            }
        )

    total_seed_inr = round(
        sum(float(t.amount_inr) for t in sorted_txs if t.utr_ref.strip().upper() in seed_upper),
        2,
    )

    return {
        "total_victim_seed_inr": total_seed_inr,
        "seed_utrs_requested": sorted(seed_upper),
        "seed_utrs_matched": sorted(seed_matched_utrs),
        "seed_utrs_missing": sorted(seed_upper - seed_matched_utrs),
        "conventions": {
            "FIFO": "First-In, First-Out (Clayton's Case) — oldest deposits leave first.",
            "PRO_RATA": "Pro-Rata (pari passu) — each withdrawal carries the account's victim share.",
            "LIBR": "Lowest Intermediate Balance Rule (Roscoe v. Winder) — conservative lien cap.",
        },
        "hops": hops,
        "accounts": account_reports,
        "trail_halts": trail_halts,
        "draft_lien_notice": _build_draft_lien_notice(account_reports, total_seed_inr),
    }


def _build_draft_lien_notice(accounts: List[Dict[str, Any]], total_seed_inr: float) -> str:
    lines = [
        "DRAFT — PROPORTIONAL LIEN REQUEST (FOR OFFICER REVIEW & SIGN-OFF)",
        "Legal Context: Proportional disputed-amount lien per BNSS s. 106 / High Court guidance (avoid blanket freeze where amount is identifiable).",
        f"Total Matched Victim Seed Amount: INR {total_seed_inr:,.2f}",
        "",
        "Recommended Per-Account Holds (Conservative LIBR Cap vs. Upper Range):",
    ]
    if not accounts:
        lines.append("  No downstream accounts matched the supplied seed UTR(s).")
        return "\n".join(lines)

    for a in accounts:
        lines.append(
            f"  - Account {a['account_id']}: Suggested Hold INR {a['suggested_lien_inr']:,.2f} "
            f"(FIFO: {a['fifo_remaining_inr']:,.2f} | Pro-Rata: {a['prorata_remaining_inr']:,.2f} | "
            f"LIBR: {a['libr_remaining_inr']:,.2f}) — UTRs: {', '.join(a['supporting_utrs'])}"
        )
    lines.append("")
    lines.append("Note: This is an unsigned draft worksheet. Verify KYC and bank balances before issuing any freeze/lien order.")
    return "\n".join(lines)
