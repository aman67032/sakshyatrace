"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import type { Finding, TimelineEvent } from "@/lib/types";

interface TimelinePaneProps {
  findings: Finding[];
  events: TimelineEvent[];
  selectedFindingId: string | null;
  filterFileId: string | null;
  onSelectFinding: (findingId: string) => void;
}

type CenterTab = "ALL" | "ALERTS" | "CONTROLS" | "TIMELINE";

const CATEGORY_STYLE: Record<
  Finding["category"],
  { label: string; dotClass: string; badgeClass: string }
> = {
  CONTRADICTION: {
    label: "Contradiction",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  METADATA_TAMPER: {
    label: "Metadata tamper",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  AI_PROVENANCE_INDICATOR: {
    label: "AI provenance",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  ENF_TIMESTAMP_RECOVERED: {
    label: "ENF timestamp",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  ENF_SPLICE_DETECTED: {
    label: "ENF splice",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  TIMELINE_GAP: {
    label: "Timeline gap",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  AMBIGUOUS_TZ: {
    label: "Ambiguous timezone",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  BENIGN_REENCODE_WARNING: {
    label: "Benign re-encode",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  ENF_LOW_SNR_INCONCLUSIVE: {
    label: "Low-SNR inconclusive",
    dotClass: "bg-[#475569]",
    badgeClass: "bg-[#E5EEF6] text-[#223854] border-[#BFD3E6]",
  },
  CODED_SLANG_CLAIM: {
    label: "Coded slang (uncertain)",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  UNVERIFIED_UTR: {
    label: "Missing UTR",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  INVOICE_MATH_MISMATCH: {
    label: "Invoice math mismatch",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  PIXEL_FORENSIC_ANOMALY: {
    label: "Pixel indicator",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  AI_SEMANTIC_LEAD: {
    label: "AI semantic lead",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  VIDEO_GRID_PRIVACY_AUDIT: {
    label: "Video 50 Hz / GPS audit",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  EVIDENCE_FIREWALL_ALERT: {
    label: "Firewall alert",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/40",
  },
  MONEY_TRAIL_HOLD: {
    label: "Money trail hold",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  MISSING_EXPECTED_EVIDENCE: {
    label: "Missing evidence",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  PLAYBOOK_STAGE_SIGNAL: {
    label: "Playbook stage",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  SHARED_CONTACT_LINK: {
    label: "Shared contact",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  SHARED_IMEI_LINK: {
    label: "Shared IMEI",
    dotClass: "bg-[#991b1b]",
    badgeClass: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  },
  CO_LOCATED_TOWER_LINK: {
    label: "Tower overlap",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
  CALL_BEFORE_TXN_LINK: {
    label: "Call → payment",
    dotClass: "bg-[#0B1F3B]",
    badgeClass: "bg-[#BFD3E6] text-[#0B1F3B] border-[#1a3e6f]/25",
  },
  POSSIBLE_AMOUNT_MATCH: {
    label: "Possible match",
    dotClass: "bg-[#0f172a]",
    badgeClass: "bg-[#E5EEF6] text-[#0B1F3B] border-[#BFD3E6]",
  },
};

function formatIst(isoUtc: string | null): string {
  if (!isoUtc) return "Unresolved TZ";
  try {
    const dt = new Date(isoUtc);
    return (
      dt.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }) + " IST"
    );
  } catch {
    return isoUtc;
  }
}

export function TimelinePane({
  findings,
  events,
  selectedFindingId,
  filterFileId,
  onSelectFinding,
}: TimelinePaneProps) {
  const [tab, setTab] = useState<CenterTab>("ALL");
  const [tzAssumeUtc, setTzAssumeUtc] = useState<boolean>(true);

  const visibleFindings = useMemo(() => {
    return findings.filter((f) => {
      if (tab === "ALERTS" && !f.is_alert) return false;
      if (tab === "CONTROLS" && f.is_alert) return false;
      if (
        filterFileId &&
        !f.evidence_pointers.some((p) => p.file_id === filterFileId)
      ) {
        return false;
      }
      return true;
    });
  }, [findings, tab, filterFileId]);

  const sortedEvents = useMemo(() => {
    return events
      .filter((e) => !filterFileId || e.file_id === filterFileId)
      .slice()
      .sort((a, b) => (a.ts_utc || "9999").localeCompare(b.ts_utc || "9999"));
  }, [events, filterFileId]);

  const handleListKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowDown" && idx < visibleFindings.length - 1) {
      e.preventDefault();
      onSelectFinding(visibleFindings[idx + 1].finding_id);
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      onSelectFinding(visibleFindings[idx - 1].finding_id);
    }
  };

  return (
    <section
      aria-label="Findings and timeline"
      className="flex min-w-0 flex-col gap-4 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Triage views">
          {(
            [
              ["ALL", `All findings (${findings.length})`],
              ["ALERTS", `Alerts (${findings.filter((f) => f.is_alert).length})`],
              ["CONTROLS", `Controls (${findings.filter((f) => !f.is_alert).length})`],
              ["TIMELINE", `Timeline (${events.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === key
                  ? "bg-[#0B1F3B] text-[#ffffff]"
                  : "border border-[#BFD3E6] bg-[#e9edf2] text-[#223854] hover:bg-[#E5EEF6]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab !== "TIMELINE" ? (
        <div className="flex flex-col gap-2">
          {visibleFindings.length === 0 && (
            <div className="rounded-md border border-dashed border-[#94a3b8] p-6 text-center text-xs text-[#223854]">
              No findings match the active file filter.
            </div>
          )}
          {visibleFindings.map((f, idx) => {
            const style = CATEGORY_STYLE[f.category];
            const isSelected = f.finding_id === selectedFindingId;
            return (
              <button
                key={f.finding_id}
                type="button"
                aria-current={isSelected ? "true" : undefined}
                onClick={() => onSelectFinding(f.finding_id)}
                onKeyDown={(e) => handleListKeyDown(e, idx)}
                className={`w-full min-w-0 rounded-md border p-3 text-left transition-colors ${
                  isSelected
                    ? "border-[#1a3e6f] bg-[#BFD3E6]"
                    : "border-[#BFD3E6] bg-[#F4F1EA] hover:bg-[#E5EEF6]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${style.dotClass}`} />
                      {style.label}
                    </span>
                    <span className="text-[11px] font-medium text-[#455972]">
                      {f.confidence.toLowerCase()} confidence
                    </span>
                  </div>

                  {f.review_decision ? (
                    <span className="inline-flex items-center gap-1 rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 text-[11px] font-semibold text-[#0B1F3B]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#0B1F3B]" strokeWidth={2} />
                      {f.review_decision.action.replaceAll("_", " ").toLowerCase()}
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#455972]">Needs review</span>
                  )}
                </div>

                <p className="mt-2 break-words text-xs leading-relaxed text-[#0B1F3B]">
                  {f.summary}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {f.evidence_pointers.map((ptr, i) => (
                    <span
                      key={i}
                      className="max-w-full break-all rounded bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10.5px] text-[#223854]"
                    >
                      {ptr.original_name}@{ptr.locator}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-2 text-xs text-[#991b1b]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#991b1b]" strokeWidth={1.75} />
              Ambiguous CDR timezone preview:
            </span>
            <button
              type="button"
              onClick={() => setTzAssumeUtc((v) => !v)}
              className="min-h-[32px] rounded border border-[#991b1b]/40 bg-[#F4F1EA] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#991b1b] hover:bg-[#BFD3E6]"
            >
              {tzAssumeUtc ? "Previewing as UTC (+05:30 IST)" : "Previewing as local IST"}
            </button>
          </div>

          <div className="contain-scroll max-h-[580px] overflow-x-auto overflow-y-auto pr-1">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#BFD3E6] text-[11px] font-semibold text-[#455972]">
                  <th className="py-2 pr-3">Aligned IST time</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2">Excerpt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#cbd5e1]">
                {sortedEvents.map((ev) => {
                  const isAmb = ev.tz_confidence === "AMBIGUOUS";
                  const displayTime = isAmb
                    ? (() => {
                        const ms = Date.parse(
                          tzAssumeUtc
                            ? ev.ts_raw.endsWith("Z")
                              ? ev.ts_raw
                              : `${ev.ts_raw}Z`
                            : `${ev.ts_raw}+05:30`
                        );
                        return Number.isNaN(ms) ? `${ev.ts_raw} (?)` : `${formatIst(new Date(ms).toISOString())} (?)`;
                      })()
                    : formatIst(ev.ts_utc);
                  return (
                    <tr key={ev.event_id} className={isAmb ? "bg-[#fef2f2]/60" : "hover:bg-[#E5EEF6]/60"}>
                      <td className="py-2 pr-3 align-top font-mono text-[11px] whitespace-nowrap text-[#0B1F3B] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#455972]" strokeWidth={1.75} />
                          {displayTime}
                        </span>
                      </td>
                      <td className="py-2 pr-3 align-top">
                        <span className="inline-block rounded bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B1F3B]">
                          {ev.source_type}
                        </span>
                        <div className="mt-0.5 font-mono text-[10px] text-[#455972]">
                          {ev.source_locator}
                        </div>
                      </td>
                      <td className="py-2 align-top text-[11.5px] leading-snug text-[#223854]">
                        {ev.raw_excerpt}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
