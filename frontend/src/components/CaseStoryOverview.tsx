"use client";

import React, { useMemo, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import type { CasePayload } from "@/lib/types";

interface CaseStoryOverviewProps {
  data: CasePayload;
  onOpenEvidence: () => void;
  onJumpToProblem?: (findingId: string) => void;
}

const STORY_STAGES = [
  { step: 1, title: "First Contact", desc: "Initial message or call" },
  { step: 2, title: "Trust / Lure", desc: "Identity or pretext built" },
  { step: 3, title: "Demand / Pressure", desc: "Urgency or OTP/amount ask" },
  { step: 4, title: "Payment / Transfer", desc: "UPI / bank ledger movement" },
  { step: 5, title: "Cover-up / Edit", desc: "Metadata or receipt tamper" },
  { step: 6, title: "Deletion / Gap", desc: "Missing record or splice" },
] as const;

export function CaseStoryOverview({
  data,
  onOpenEvidence,
}: CaseStoryOverviewProps) {
  const [copied, setCopied] = useState(false);

  const files = data.evidence_files ?? [];
  const events = data.events ?? [];
  const findings = data.findings ?? [];

  const alertCount = useMemo(
    () => findings.filter((f) => f.is_alert).length,
    [findings]
  );

  // Extract unique entities / top active parties from events & files
  const { entityCount, topParties } = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (raw?: string | null) => {
      const val = raw?.trim();
      if (!val || val.length < 2) return;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    };

    events.forEach((ev) => {
      bump(ev.actor_from);
      bump(ev.actor_to);
      bump(ev.utr_ref);
    });
    files.forEach((f) => bump(f.original_name));

    const sortedParties = Array.from(counts.entries())
      .filter(([name]) => !files.some((f) => f.original_name === name))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      entityCount: counts.size,
      topParties: sortedParties,
    };
  }, [events, files]);

  // Key anomaly plain-English labels (top 3 alerts)
  const keyAnomalies = useMemo(() => {
    const labelFor = (cat: string, summary: string) => {
      const c = cat.toUpperCase();
      if (c === "AMBIGUOUS_TZ") return "Call record is missing its timezone";
      if (c === "CONTRADICTION") return "Chat claims conflict with bank ledger";
      if (c === "CODED_SLANG_CLAIM") return "Coded money term needs human check";
      if (c === "METADATA_TAMPER") return "Document metadata shows post-creation edits";
      if (c === "ENF_SPLICE_DETECTED") return "50 Hz audio discontinuity suggests splice";
      return summary.length > 68 ? `${summary.slice(0, 65)}…` : summary;
    };
    const alerts = findings.filter((f) => f.is_alert);
    const list = (alerts.length > 0 ? alerts : findings).slice(0, 3);
    return list.map((f) => labelFor(f.category, f.summary));
  }, [findings]);

  // Brief text for one-click Copy Brief
  const briefText = useMemo(() => {
    const keyParties = topParties
      .slice(0, 3)
      .map(([name, count]) => `${name} (${count} records)`)
      .join(", ");
    const linkFindings = findings.filter((f) =>
      [
        "SHARED_CONTACT_LINK",
        "SHARED_IMEI_LINK",
        "CO_LOCATED_TOWER_LINK",
        "CALL_BEFORE_TXN_LINK",
        "POSSIBLE_AMOUNT_MATCH",
      ].includes(f.category)
    );
    const linksBlock =
      linkFindings.length > 0
        ? [
            `Cross-Evidence Links (${linkFindings.length}):`,
            ...linkFindings.slice(0, 4).map((f) => `- ${f.category}: ${f.summary}`),
          ]
        : [];
    return [
      `INVESTIGATOR CASE BRIEF (AUTO-GENERATED FROM EVIDENCE)`,
      `Case ${data.case_id}: ${files.length} vaulted file(s) containing ${events.length} indexed record(s), ${entityCount} linked entity/contact(s), and ${alertCount} alert(s) requiring officer review.`,
      keyParties
        ? `Key Number(s) / Party(ies) of Interest (highest activity — verify subscriber KYC before attributing fault): ${keyParties}.`
        : "Key Number(s) / Party(ies) of Interest: None extracted yet.",
      `Key anomalies to verify: ${keyAnomalies.join(" · ") || "None flagged yet."}`,
      ...linksBlock,
      `Recommended next step: Review and Confirm/Reject findings in Evidence & Review to seal the BSA Sec. 63(4) hash chain.`,
    ].join("\n");
  }, [data.case_id, files.length, events.length, entityCount, alertCount, topParties, keyAnomalies, findings]);

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(briefText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Compute simple count indicator per story stage from events/findings keywords
  const stageCounts = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0];
    events.forEach((ev) => {
      const txt = `${ev.event_type} ${ev.raw_excerpt}`.toLowerCase();
      if (txt.includes("call") || txt.includes("hello") || txt.includes("hi ")) counts[0] += 1;
      else if (txt.includes("kyc") || txt.includes("bank") || txt.includes("officer")) counts[1] += 1;
      else if (txt.includes("otp") || txt.includes("pin") || txt.includes("urgent")) counts[2] += 1;
      else if (ev.amount_inr || ev.utr_ref || txt.includes("upi") || txt.includes("rs")) counts[3] += 1;
    });
    findings.forEach((f) => {
      const cat = f.category.toUpperCase();
      if (cat.includes("TAMPER") || cat.includes("CONTRADICTION") || cat.includes("INVOICE")) {
        counts[4] += 1;
      } else if (cat.includes("GAP") || cat.includes("MISSING") || cat.includes("SPLICE") || cat.includes("TZ")) {
        counts[5] += 1;
      } else if (cat.includes("MONEY") || cat.includes("UTR")) {
        counts[3] += 1;
      }
    });
    return counts;
  }, [events, findings]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Full Auto-Generated INVESTIGATOR CASE BRIEF at start of case */}
      <section className="rounded-lg border border-[#BFD3E6] bg-[#E5EEF6]/65 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-4xl">
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0B1F3B]">
              Investigator Case Brief (Auto-Generated From Evidence)
            </p>
            <div className="mt-3 flex flex-col gap-2 text-sm leading-relaxed text-[#223854]">
              <p>
                Case <strong className="font-mono text-[#0B1F3B]">{data.case_id}</strong>:{" "}
                <strong className="text-[#0B1F3B]">{files.length}</strong> vaulted file(s) containing{" "}
                <strong className="text-[#0B1F3B]">{events.length}</strong> indexed record(s),{" "}
                <strong className="text-[#0B1F3B]">{entityCount}</strong> linked entity/contact(s),
                and <strong className="text-[#940400]">{alertCount}</strong> alert(s) requiring
                officer review.
              </p>
              {topParties.length > 0 && (
                <p>
                  <strong className="font-semibold text-[#0B1F3B]">
                    Key Number(s) / Party(ies) of Interest
                  </strong>{" "}
                  (highest activity — verify subscriber KYC before attributing fault):{" "}
                  {topParties
                    .slice(0, 3)
                    .map(([name, count]) => `${name} (${count} records)`)
                    .join(", ")}
                  .
                </p>
              )}
              <p>
                <strong className="font-semibold text-[#0B1F3B]">Key anomalies to verify:</strong>{" "}
                {keyAnomalies.length > 0 ? keyAnomalies.join(" · ") : "None flagged yet."}
              </p>
              <p>
                <strong className="font-semibold text-[#0B1F3B]">Recommended next step:</strong>{" "}
                Review and Confirm/Reject findings in Evidence &amp; Review to seal the BSA Sec.
                63(4) hash chain (audit chain currently{" "}
                <strong className={data.audit_chain_valid ? "text-[#0B1F3B]" : "text-[#940400]"}>
                  {data.audit_chain_valid ? "valid" : "tampered"}
                </strong>
                ).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-4 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Brief copied" : "Copy Brief"}</span>
          </button>
        </div>

        {/* 4 KPI Pills */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {[
            { value: files.length, label: "Files" },
            { value: events.length, label: "Events" },
            { value: alertCount, label: "Alerts" },
            { value: entityCount, label: "Entities" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`inline-flex items-baseline gap-2 rounded-md border px-3.5 py-2 ${
                kpi.label === "Alerts" && kpi.value > 0
                  ? "border-[#940400]/45 bg-[#F9E6E5]"
                  : "border-[#BFD3E6] bg-[#F4F1EA]"
              }`}
            >
              <span
                className={`font-mono text-base font-bold tabular-nums ${
                  kpi.label === "Alerts" && kpi.value > 0 ? "text-[#940400]" : "text-[#0B1F3B]"
                }`}
              >
                {kpi.value}
              </span>
              <span className="text-xs font-semibold text-[#223854]">{kpi.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 6-Stage Case Story Arc Strip */}
      <section aria-labelledby="story-arc-heading">
        <h2
          id="story-arc-heading"
          className="mb-3 font-mono text-xs font-bold uppercase tracking-wider text-[#0B1F3B]"
        >
          Case Story Arc
        </h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          {STORY_STAGES.map((stage, idx) => {
            const count = stageCounts[idx] ?? 0;
            return (
              <button
                key={stage.step}
                type="button"
                onClick={onOpenEvidence}
                className="flex flex-col items-start rounded-lg border-[1.5px] border-[#BFD3E6] bg-[#F4F1EA] p-3.5 text-left transition-colors hover:bg-[#BFD3E6]/60"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-sm bg-[#0B1F3B] font-mono text-[11px] font-bold text-[#F4F1EA]">
                    {stage.step}
                  </span>
                  {count > 0 && (
                    <span className="rounded border border-[#BFD3E6] bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B1F3B]">
                      {count}
                    </span>
                  )}
                </div>
                <div className="mt-2.5 text-sm font-bold leading-snug text-[#0B1F3B]">
                  {stage.title}
                </div>
                <div className="mt-1 text-xs text-[#455972]">{stage.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Short Top Active Parties Row */}
      <section
        aria-labelledby="top-parties-heading"
        className="rounded-lg border-[1.5px] border-[#BFD3E6] bg-[#F4F1EA] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="top-parties-heading"
            className="font-mono text-xs font-bold uppercase tracking-wider text-[#0B1F3B]"
          >
            Top Active Parties
          </h2>
          <span className="text-xs text-[#455972]">
            Most frequent actors &amp; transaction refs across records
          </span>
        </div>

        {topParties.length === 0 ? (
          <p className="mt-3 text-sm text-[#455972]">
            No party identifiers extracted yet. Upload CDR, chat, or bank CSV files to populate.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {topParties.map(([party, count]) => (
              <span
                key={party}
                className="inline-flex items-center gap-2 rounded-md border-[1.5px] border-[#BFD3E6] bg-[#E5EEF6] px-3 py-1.5 font-mono text-xs font-medium text-[#0B1F3B]"
              >
                <span className="max-w-[180px] truncate">{party}</span>
                <span className="rounded bg-[#0B1F3B] px-1.5 py-0.5 text-[10px] font-bold text-[#F4F1EA] tabular-nums">
                  {count}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Single Primary CTA */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onOpenEvidence}
          className="inline-flex min-h-[48px] items-center gap-2.5 rounded-md border-[1.5px] border-[#BFD3E6] bg-[#0B1F3B] px-6 text-sm font-bold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
        >
          <span>Open Evidence &amp; Review</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
