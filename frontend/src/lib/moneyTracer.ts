export interface LedgerTx {
  tx_id: string;
  utr_ref: string;
  ts_utc: string;
  from_account: string;
  to_account: string;
  amount_inr: number;
  source_file?: string;
  source_locator?: string;
  sha256?: string;
  narration?: string;
}

export interface TracedHop {
  tx_id: string;
  utr_ref: string;
  ts_utc: string;
  from_account: string;
  to_account: string;
  amount_inr: number;
  is_seed: boolean;
  fifo_tainted_inr: number;
  prorata_tainted_inr: number;
  libr_tainted_inr: number;
  source_file: string;
  source_locator: string;
  sha256: string;
}

export interface AccountLienReport {
  account_id: string;
  statement_available: boolean;
  opening_balance_inr: number;
  ending_balance_inr: number;
  fifo_remaining_inr: number;
  prorata_remaining_inr: number;
  libr_remaining_inr: number;
  suggested_lien_inr: number;
  lien_range_inr: [number, number];
  risk_indicators: string[];
  mitigating_indicators: string[];
  role_note: string;
  supporting_utrs: string[];
  supporting_txs: TracedHop[];
}

export interface TrailHalt {
  account_id: string;
  untraced_inflow_inr: number;
  reason: string;
  lawful_next_step: string;
}

export interface MoneyTraceResult {
  total_victim_seed_inr: number;
  seed_utrs_requested: string[];
  seed_utrs_matched: string[];
  seed_utrs_missing: string[];
  conventions: {
    FIFO: string;
    PRO_RATA: string;
    LIBR: string;
  };
  hops: TracedHop[];
  accounts: AccountLienReport[];
  trail_halts: TrailHalt[];
  draft_lien_notice: string;
}

interface InternalAccount {
  account_id: string;
  opening_balance: number;
  total_balance: number;
  fifo_lots: Array<{ amount: number; is_victim: boolean }>;
  prorata_victim: number;
  libr_victim: number;
  victim_received_fifo: number;
  victim_received_prorata: number;
  victim_received_libr: number;
  inflow_count: number;
  outflow_count: number;
  first_in_ts: string | null;
  first_out_after_in_ts: string | null;
  distinct_out_recipients: Set<string>;
  supporting_txs: TracedHop[];
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function parseMs(ts: string): number {
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

function fifoVictimBalance(lots: Array<{ amount: number; is_victim: boolean }>): number {
  let sum = 0;
  for (const l of lots) {
    if (l.is_victim) sum += l.amount;
  }
  return sum;
}

function consumeFifo(lots: Array<{ amount: number; is_victim: boolean }>, debit: number): number {
  let remaining = debit;
  let taintedOut = 0;
  while (remaining > 1e-9 && lots.length > 0) {
    const head = lots[0];
    const take = Math.min(head.amount, remaining);
    if (head.is_victim) taintedOut += take;
    head.amount -= take;
    remaining -= take;
    if (head.amount <= 1e-9) lots.shift();
  }
  return taintedOut;
}

/**
 * Deterministic multi-hop victim-rupee tracer computing FIFO, Pro-Rata, and LIBR
 * side by side with exact transaction citations and trail-halt detection.
 */
export function traceVictimFunds(
  transactions: LedgerTx[],
  victimSeedUtrs: string[],
  options?: {
    openingBalances?: Record<string, number>;
    availableStatementAccounts?: string[];
  }
): MoneyTraceResult {
  const openingBalances = options?.openingBalances ?? {};
  const seedSet = new Set(victimSeedUtrs.map((u) => u.trim().toUpperCase()).filter(Boolean));
  const sortedTxs = [...transactions].sort((a, b) => {
    const dt = parseMs(a.ts_utc) - parseMs(b.ts_utc);
    return dt !== 0 ? dt : a.tx_id.localeCompare(b.tx_id);
  });

  const accounts = new Map<string, InternalAccount>();
  const getAcct = (rawId: string): InternalAccount => {
    const id = rawId.trim().toUpperCase() || "UNKNOWN";
    let st = accounts.get(id);
    if (!st) {
      const ob = openingBalances[rawId] ?? openingBalances[id] ?? 0;
      st = {
        account_id: id,
        opening_balance: ob,
        total_balance: ob,
        fifo_lots: ob > 1e-9 ? [{ amount: ob, is_victim: false }] : [],
        prorata_victim: 0,
        libr_victim: 0,
        victim_received_fifo: 0,
        victim_received_prorata: 0,
        victim_received_libr: 0,
        inflow_count: 0,
        outflow_count: 0,
        first_in_ts: null,
        first_out_after_in_ts: null,
        distinct_out_recipients: new Set<string>(),
        supporting_txs: [],
      };
      accounts.set(id, st);
    }
    return st;
  };

  const coveredAccounts = options?.availableStatementAccounts
    ? new Set(options.availableStatementAccounts.map((a) => a.trim().toUpperCase()))
    : new Set(sortedTxs.map((t) => t.from_account.trim().toUpperCase()).filter(Boolean));

  const hops: TracedHop[] = [];
  const trailHalts: TrailHalt[] = [];
  const matchedSeeds = new Set<string>();
  let totalSeedInr = 0;

  for (const tx of sortedTxs) {
    const amt = Number(tx.amount_inr);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const utrNorm = tx.utr_ref.trim().toUpperCase();
    const sender = getAcct(tx.from_account);
    const receiver = getAcct(tx.to_account);
    const isSeed = seedSet.has(utrNorm);

    let taintedFifo = 0;
    let taintedProrata = 0;
    let taintedLibr = 0;

    if (isSeed) {
      matchedSeeds.add(utrNorm);
      totalSeedInr += amt;
      taintedFifo = amt;
      taintedProrata = amt;
      taintedLibr = amt;
    } else {
      taintedFifo = consumeFifo(sender.fifo_lots, amt);

      const ratio = sender.total_balance > 1e-9 ? Math.max(0, Math.min(1, sender.prorata_victim / sender.total_balance)) : 0;
      taintedProrata = Math.min(sender.prorata_victim, amt * ratio);
      sender.prorata_victim = Math.max(0, sender.prorata_victim - taintedProrata);

      const cleanAvail = Math.max(0, sender.total_balance - sender.libr_victim);
      const overflow = Math.max(0, amt - cleanAvail);
      taintedLibr = Math.min(sender.libr_victim, overflow);
      sender.libr_victim = Math.max(0, sender.libr_victim - taintedLibr);

      sender.total_balance = Math.max(0, sender.total_balance - amt);
      sender.libr_victim = Math.min(sender.libr_victim, sender.total_balance);

      sender.outflow_count += 1;
      if (receiver.account_id !== sender.account_id) {
        sender.distinct_out_recipients.add(receiver.account_id);
        if (sender.first_in_ts && !sender.first_out_after_in_ts) {
          sender.first_out_after_in_ts = tx.ts_utc;
        }
      }
    }

    receiver.total_balance += amt;
    const cleanFifo = Math.max(0, amt - taintedFifo);
    if (taintedFifo > 1e-9) receiver.fifo_lots.push({ amount: taintedFifo, is_victim: true });
    if (cleanFifo > 1e-9) receiver.fifo_lots.push({ amount: cleanFifo, is_victim: false });

    receiver.prorata_victim += taintedProrata;
    receiver.libr_victim += taintedLibr;
    receiver.victim_received_fifo += taintedFifo;
    receiver.victim_received_prorata += taintedProrata;
    receiver.victim_received_libr += taintedLibr;
    receiver.inflow_count += 1;

    if (Math.max(taintedFifo, taintedProrata, taintedLibr) > 1e-6) {
      if (!receiver.first_in_ts) receiver.first_in_ts = tx.ts_utc;
      const hop: TracedHop = {
        tx_id: tx.tx_id,
        utr_ref: utrNorm,
        ts_utc: tx.ts_utc,
        from_account: sender.account_id,
        to_account: receiver.account_id,
        amount_inr: r2(amt),
        is_seed: isSeed,
        fifo_tainted_inr: r2(taintedFifo),
        prorata_tainted_inr: r2(taintedProrata),
        libr_tainted_inr: r2(taintedLibr),
        source_file: tx.source_file ?? "",
        source_locator: tx.source_locator ?? "",
        sha256: tx.sha256 ?? "",
      };
      hops.push(hop);
      receiver.supporting_txs.push(hop);
      if (!isSeed) sender.supporting_txs.push(hop);
    }
  }

  const accountReports: AccountLienReport[] = [];
  for (const [acctId, st] of [...accounts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (
      st.inflow_count === 0 ||
      Math.max(st.victim_received_fifo, st.victim_received_prorata, st.victim_received_libr) <= 1e-6
    ) {
      continue;
    }
    const fifoBal = fifoVictimBalance(st.fifo_lots);
    const capped = [
      Math.min(st.total_balance, fifoBal),
      Math.min(st.total_balance, st.prorata_victim),
      Math.min(st.total_balance, st.libr_victim),
    ];
    const lowLien = Math.min(...capped);
    const highLien = Math.max(...capped);
    const suggestedLien = Math.min(st.total_balance, st.libr_victim);
    const hasStatement = coveredAccounts.has(acctId);

    const riskIndicators: string[] = [];
    const mitigatingIndicators: string[] = [];

    if (st.first_in_ts && st.first_out_after_in_ts) {
      const deltaMin = (parseMs(st.first_out_after_in_ts) - parseMs(st.first_in_ts)) / 60_000;
      if (deltaMin >= 0 && deltaMin <= 30) {
        riskIndicators.push(`Rapid pass-through outflow (${deltaMin.toFixed(1)} min after credit)`);
      }
    }
    if (st.distinct_out_recipients.size >= 2) {
      riskIndicators.push(
        `Fan-out fragmentation to ${st.distinct_out_recipients.size} distinct downstream accounts`
      );
    }
    if (st.opening_balance >= 50_000) {
      mitigatingIndicators.push(
        `Substantial pre-existing balance (INR ${st.opening_balance.toLocaleString("en-IN")}) — possible unwitting recipient or merchant`
      );
    }
    if (st.outflow_count === 0 && hasStatement) {
      mitigatingIndicators.push("No rapid onward transfer observed within statement window");
    }
    if (!hasStatement) {
      mitigatingIndicators.push(
        "Outgoing statement for this account is missing from case file; onward flow unknown"
      );
      trailHalts.push({
        account_id: acctId,
        untraced_inflow_inr: r2(Math.max(st.victim_received_fifo, st.victim_received_prorata)),
        reason: `Statement for account ${acctId} missing — trail halts here.`,
        lawful_next_step: `Issue BNSS s. 94 / 1930 NCRP notice to bank nodal officer for ${acctId} statement & KYC.`,
      });
    }

    accountReports.push({
      account_id: acctId,
      statement_available: hasStatement,
      opening_balance_inr: r2(st.opening_balance),
      ending_balance_inr: r2(st.total_balance),
      fifo_remaining_inr: r2(fifoBal),
      prorata_remaining_inr: r2(st.prorata_victim),
      libr_remaining_inr: r2(st.libr_victim),
      suggested_lien_inr: r2(suggestedLien),
      lien_range_inr: [r2(lowLien), r2(highLien)],
      risk_indicators: riskIndicators,
      mitigating_indicators: mitigatingIndicators,
      role_note: "Investigative indicator only — never a guilt or confirmed-mule determination.",
      supporting_utrs: [...new Set(st.supporting_txs.map((t) => t.utr_ref))].sort(),
      supporting_txs: st.supporting_txs,
    });
  }

  const noticeLines = [
    "DRAFT — PROPORTIONAL LIEN REQUEST (FOR OFFICER REVIEW & SIGN-OFF)",
    "Legal Context: Proportional disputed-amount lien per BNSS s. 106 / High Court guidance (avoid blanket freeze where amount is identifiable).",
    `Total Matched Victim Seed Amount: INR ${totalSeedInr.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
    "",
    "Recommended Per-Account Holds (Conservative LIBR Cap vs. Upper Range):",
    ...(accountReports.length === 0
      ? ["  No downstream accounts matched the supplied seed UTR(s)."]
      : accountReports.map(
          (a) =>
            `  - Account ${a.account_id}: Suggested Hold INR ${a.suggested_lien_inr.toLocaleString("en-IN", {
              minimumFractionDigits: 2,
            })} (FIFO: ${a.fifo_remaining_inr.toLocaleString("en-IN")} | Pro-Rata: ${a.prorata_remaining_inr.toLocaleString(
              "en-IN"
            )} | LIBR: ${a.libr_remaining_inr.toLocaleString("en-IN")}) — UTRs: ${a.supporting_utrs.join(", ")}`
        )),
    "",
    "Note: Unsigned draft worksheet. Verify KYC and live bank balances before issuing any lien order.",
  ];

  return {
    total_victim_seed_inr: r2(totalSeedInr),
    seed_utrs_requested: [...seedSet].sort(),
    seed_utrs_matched: [...matchedSeeds].sort(),
    seed_utrs_missing: [...seedSet].filter((u) => !matchedSeeds.has(u)).sort(),
    conventions: {
      FIFO: "First-In, First-Out (Clayton's Case) — oldest deposits leave first.",
      PRO_RATA: "Pro-Rata (pari passu) — each withdrawal carries the account's victim share.",
      LIBR: "Lowest Intermediate Balance Rule (Roscoe v. Winder) — conservative lien cap.",
    },
    hops,
    accounts: accountReports,
    trail_halts: trailHalts,
    draft_lien_notice: noticeLines.join("\n"),
  };
}
