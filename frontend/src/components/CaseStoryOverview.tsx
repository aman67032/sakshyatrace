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

  // Brief text for one-click Copy Brief
  const briefText = useMemo(() => {
    const reviewed = findings.filter((f) => f.review_decision).length;
    const topIssues = findings
      .slice(0, 3)
      .map((f) => `- ${f.category}: ${f.summary}`)
      .join("\n");
    return [
      `INVESTIGATOR CASE BRIEF — ${data.case_id}`,
      `Files: ${files.length} | Events: ${events.length} | Alerts: ${alertCount} | Entities: ${entityCount} | Reviewed: ${reviewed}/${findings.length}`,
      `Audit Chain: ${data.audit_chain_valid ? "Valid" : "Tampered"}`,
      "",
      "Key Findings:",
      topIssues || "- No findings recorded.",
    ].join("\n");
  }, [data, files.length, events.length, alertCount, entityCount, findings]);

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
      {/* Compact INVESTIGATOR CASE BRIEF */}
      <section className="rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#455972]">
              Investigator Case Brief · {data.case_id}
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0B1F3B] sm:text-3xl">
              Case Overview &amp; Story
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#223854]">
              {files.length} locked source files produced {events.length} timeline events and{" "}
              {findings.length} reviewable findings ({alertCount} alerts). Audit hash chain is{" "}
              <strong className="font-semibold text-[#0B1F3B]">
                {data.audit_chain_valid ? "valid" : "tampered"}
              </strong>
              . Open Evidence &amp; Review to inspect files, filter entities, and confirm or reject
              each alert.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#BFD3E6] px-4 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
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
              className="inline-flex items-baseline gap-2 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#E5EEF6] px-3.5 py-2"
            >
              <span className="font-mono text-base font-bold text-[#0B1F3B] tabular-nums">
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
                className="flex flex-col items-start rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] p-3.5 text-left transition-colors hover:bg-[#BFD3E6]/60"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-sm bg-[#0B1F3B] font-mono text-[11px] font-bold text-[#F4F1EA]">
                    {stage.step}
                  </span>
                  {count > 0 && (
                    <span className="rounded border border-[#0B1F3B] bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B1F3B]">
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
        className="rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] p-5"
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
                className="inline-flex items-center gap-2 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#E5EEF6] px-3 py-1.5 font-mono text-xs font-medium text-[#0B1F3B]"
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
          className="inline-flex min-h-[48px] items-center gap-2.5 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#0B1F3B] px-6 text-sm font-bold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
        >
          <span>Open Evidence &amp; Review</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
