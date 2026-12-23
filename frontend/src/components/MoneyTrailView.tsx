"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Info, Scale } from "lucide-react";
import type { Finding, TimelineEvent } from "@/lib/types";
import { traceVictimFunds, type LedgerTx } from "@/lib/moneyTracer";

interface MoneyTrailViewProps {
  events: TimelineEvent[];
  findings?: Finding[];
  caseId: string;
}

const DEMO_MULTI_HOP_TXS: LedgerTx[] = [
  {
    tx_id: "DEMO-T1",
    utr_ref: "UTR4288109921",
    ts_utc: "2026-10-14T05:37:12Z",
    from_account: "VICTIM_ACCT_9012",
    to_account: "MULE_B_4418",
    amount_inr: 50_000,
    source_file: "bank_statement.csv",
    source_locator: "row:6",
  },
  {
    tx_id: "DEMO-T2",
    utr_ref: "UTR4288110488",
    ts_utc: "2026-10-14T05:49:00Z",
    from_account: "MULE_B_4418",
    to_account: "ACCT_C_8821",
    amount_inr: 60_000,
    source_file: "mule_b_statement.csv",
    source_locator: "row:11",
  },
  {
    tx_id: "DEMO-T3",
    utr_ref: "UTR4288111209",
    ts_utc: "2026-10-14T06:02:00Z",
    from_account: "MULE_B_4418",
    to_account: "ACCT_D_3309",
    amount_inr: 20_000,
    source_file: "mule_b_statement.csv",
    source_locator: "row:14",
  },
];

function formatInr(n: number): string {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function MoneyTrailView({ events, findings = [], caseId }: MoneyTrailViewProps) {
  const caseBankTxs = useMemo<LedgerTx[]>(() => {
    return events
      .filter((ev) => ev.source_type === "BANK_CSV" && typeof ev.amount_inr === "number" && ev.amount_inr > 0)
      .map((ev, idx) => ({
        tx_id: ev.event_id || `BANK-${idx + 1}`,
        utr_ref: ev.utr_ref || `ROW-${idx + 1}`,
        ts_utc: ev.ts_utc || ev.ts_raw,
        from_account: ev.actor_from || "VICTIM_ACCOUNT",
        to_account: ev.actor_to || "BENEFICIARY_ACCOUNT",
        amount_inr: ev.amount_inr as number,
        source_file: ev.file_id || "uploaded_bank.csv",
        source_locator: ev.source_locator,
      }));
  }, [events]);

  const [mode, setMode] = useState<"CASE" | "DEMO">(caseBankTxs.length > 0 ? "CASE" : "DEMO");
  const [copied, setCopied] = useState(false);

  const trace = useMemo(() => {
    if (mode === "CASE" && caseBankTxs.length > 0) {
      const disputedUtrs = new Set<string>();
      for (const f of findings) {
        if (
          f.category === "CONTRADICTION" ||
          f.category === "UNVERIFIED_UTR" ||
          f.category === "CODED_SLANG_CLAIM"
        ) {
          const u = typeof f.metadata?.utr_ref === "string" ? f.metadata.utr_ref.toUpperCase() : null;
          if (u) disputedUtrs.add(u);
        }
      }
      const seedUtrs =
        disputedUtrs.size > 0
          ? [...disputedUtrs]
          : caseBankTxs.filter((t) => t.amount_inr >= 10_000).map((t) => t.utr_ref);
      return traceVictimFunds(
        caseBankTxs,
        seedUtrs.length > 0 ? seedUtrs : [caseBankTxs[0].utr_ref]
      );
    }
    return traceVictimFunds(DEMO_MULTI_HOP_TXS, ["UTR4288109921"], {
      openingBalances: { MULE_B_4418: 50_000 },
      availableStatementAccounts: ["VICTIM_ACCT_9012", "MULE_B_4418"],
    });
  }, [mode, caseBankTxs, findings]);

  const copyNotice = async () => {
    try {
      await navigator.clipboard.writeText(trace.draft_lien_notice);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Editorial Split Header */}
      <section className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
        <div className="grid grid-cols-1 items-center gap-6 p-5 sm:p-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2.5 py-1 text-[11px] font-medium text-[#223854]">
              <Scale className="h-3.5 w-3.5 text-[#0B1F3B]" />
              BNSS s. 106 &amp; High Court Proportional Lien Advisor · {caseId}
            </div>
            <h1 className="mt-3 text-xl font-semibold tracking-tight text-[#0B1F3B] sm:text-2xl">
              Victim-Rupee Tracer &amp; Proportional Lien Advisor
            </h1>
            <p className="mt-1.5 max-w-[62ch] text-xs leading-relaxed text-[#223854] sm:text-sm">
              Compares <strong className="text-[#0B1F3B]">FIFO (Clayton&apos;s Case)</strong>,{" "}
              <strong className="text-[#0B1F3B]">Pro-Rata</strong>, and{" "}
              <strong className="text-[#0B1F3B]">LIBR (Roscoe v. Winder)</strong> side by side so officers
              request a defensible per-account hold instead of a blanket freeze.
            </p>

            {/* Dataset Toggle + Summary Chips */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Ledger source mode"
                className="inline-flex rounded-md border border-[#94a3b8] bg-[#E5EEF6] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setMode("DEMO")}
                  className={`pressable min-h-[36px] rounded px-3 text-xs font-medium ${
                    mode === "DEMO" ? "bg-[#0B1F3B] text-[#ffffff]" : "text-[#223854] hover:text-[#0B1F3B]"
                  }`}
                >
                  Multi-Hop Commingled Demo
                </button>
                <button
                  type="button"
                  disabled={caseBankTxs.length === 0}
                  onClick={() => setMode("CASE")}
                  className={`pressable min-h-[36px] rounded px-3 text-xs font-medium disabled:opacity-40 ${
                    mode === "CASE" ? "bg-[#0B1F3B] text-[#ffffff]" : "text-[#223854] hover:text-[#0B1F3B]"
                  }`}
                >
                  Case CSV Rows ({caseBankTxs.length})
                </button>
              </div>
              <span className="font-mono text-[11px] text-[#455972] tabular-nums">
                Seed: {formatInr(trace.total_victim_seed_inr)} · {trace.accounts.length} accounts ·{" "}
                {trace.trail_halts.length} trail halts
              </span>
            </div>
          </div>

          <figure className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#e9edf2]">
            <img
              src="/illustrations/money-trail-flow.jpg"
              alt="Editorial illustration of ledger flows branching into accounts with a brass caliper measuring one proportional slice"
              className="aspect-[16/10] w-full object-cover"
            />
          </figure>
        </div>
      </section>

      {/* Side-by-Side Legal Convention Table */}
      <section className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#BFD3E6] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#0B1F3B]">
            Per-Account Commingled Balance &amp; Suggested Hold
          </h2>
          <span className="text-[11px] text-[#455972]">
            {mode === "DEMO"
              ? "Illustrative 2-hop scenario (₹50k opening + ₹50k victim → ₹60k & ₹20k)"
              : "Computed directly from uploaded BANK_CSV rows"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#BFD3E6] bg-[#E5EEF6] text-[11px] font-semibold text-[#223854]">
                <th className="px-4 py-2.5">Account</th>
                <th className="px-4 py-2.5 text-right">Ending Bal.</th>
                <th className="px-4 py-2.5 text-right">FIFO</th>
                <th className="px-4 py-2.5 text-right">Pro-Rata</th>
                <th className="px-4 py-2.5 text-right">LIBR (Cap)</th>
                <th className="px-4 py-2.5 text-right">Lien Range</th>
                <th className="px-4 py-2.5">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#cbd5e1] tabular-nums">
              {trace.accounts.map((a) => (
                <tr key={a.account_id} className="hover:bg-[#E5EEF6]/60">
                  <td className="px-4 py-3 font-mono font-semibold text-[#0B1F3B]">{a.account_id}</td>
                  <td className="px-4 py-3 text-right text-[#223854]">
                    {formatInr(a.ending_balance_inr)}
                  </td>
                  <td className="px-4 py-3 text-right text-[#223854]">
                    {formatInr(a.fifo_remaining_inr)}
                  </td>
                  <td className="px-4 py-3 text-right text-[#223854]">
                    {formatInr(a.prorata_remaining_inr)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-[#0B1F3B]">
                    {formatInr(a.libr_remaining_inr)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-[11px] text-[#0B1F3B]">
                    {formatInr(a.lien_range_inr[0])} – {formatInr(a.lien_range_inr[1])}
                  </td>
                  <td className="px-4 py-3">
                    {a.statement_available ? (
                      <span className="inline-flex rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 text-[11px] font-medium text-[#0B1F3B]">
                        Available
                      </span>
                    ) : (
                      <span className="inline-flex rounded border border-[#991b1b]/30 bg-[#fef2f2] px-2 py-0.5 text-[11px] font-medium text-[#991b1b]">
                        Missing (halt)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Balanced Role Indicators + Trail Halts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5">
          <h2 className="text-sm font-semibold text-[#0B1F3B]">Balanced Account Indicators</h2>
          <p className="mt-1 text-xs text-[#455972]">
            Investigative indicators only — never a guilt or confirmed-mule determination.
          </p>
          <div className="mt-3 space-y-3">
            {trace.accounts.map((a) => (
              <div key={a.account_id} className="rounded-md border border-[#BFD3E6] bg-[#E5EEF6] p-3 text-xs">
                <div className="font-mono font-semibold text-[#0B1F3B]">{a.account_id}</div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-semibold text-[#991b1b]">
                      Layering / velocity signals
                    </div>
                    {a.risk_indicators.length > 0 ? (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#223854]">
                        {a.risk_indicators.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-[#455972]">None observed</p>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#0B1F3B]">
                      Mitigating / unwitting signals
                    </div>
                    {a.mitigating_indicators.length > 0 ? (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#223854]">
                        {a.mitigating_indicators.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-[#455972]">None observed</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-5">
          {/* Trail Halts */}
          <section className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5">
            <h2 className="text-sm font-semibold text-[#0B1F3B]">Trail Halts &amp; Missing Statements</h2>
            {trace.trail_halts.length === 0 ? (
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#223854]">
                <Info className="h-3.5 w-3.5 text-[#0B1F3B]" />
                No missing statement halts in the selected ledger view.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5 text-xs">
                {trace.trail_halts.map((h) => (
                  <li
                    key={h.account_id}
                    className="rounded-md border border-[#991b1b]/30 bg-[#fef2f2] p-3 text-[#0B1F3B]"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#991b1b]">
                      <AlertTriangle className="h-3.5 w-3.5 text-[#991b1b]" />
                      {h.reason}
                    </div>
                    <p className="mt-1 text-[#223854]">{h.lawful_next_step}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Draft Proportional Lien Notice */}
          <section className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#0B1F3B]">Draft Proportional Lien Notice</h2>
              <button
                type="button"
                onClick={copyNotice}
                className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#E5EEF6] px-3 text-xs font-medium text-[#0B1F3B] hover:bg-[#e9edf2]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#0B1F3B]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#0B1F3B]" />
                    Copy draft notice
                  </>
                )}
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-md border border-[#BFD3E6] bg-[#e9edf2] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[#223854]">
              {trace.draft_lien_notice}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
