"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Clock, Search } from "lucide-react";
import type { TimelineEvent } from "@/lib/types";
import { humanizeFileType } from "@/lib/humanize";
import type { EvidenceFile } from "@/lib/types";

interface FullTimelineViewProps {
  events: TimelineEvent[];
}

type SourceFilter = "ALL" | "BANK_CSV" | "CDR_CSV" | "WHATSAPP_TXT" | "AUDIO_WAV";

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

export function FullTimelineView({ events }: FullTimelineViewProps) {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("ALL");
  const [query, setQuery] = useState("");
  const [tzAssumeUtc, setTzAssumeUtc] = useState(true);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((e) => {
        if (sourceFilter !== "ALL" && e.source_type !== sourceFilter) return false;
        if (q && !e.raw_excerpt.toLowerCase().includes(q) && !(e.utr_ref || "").toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => (a.ts_utc || "9999").localeCompare(b.ts_utc || "9999"));
  }, [events, sourceFilter, query]);

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-line-strong bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
        <div>
          <h2 className="text-base font-semibold text-ink tabular-nums">
            Unified chronological timeline ({rows.length} events)
          </h2>
          <p className="mt-0.5 text-xs text-ink-secondary">
            All bank transfers, calls, WhatsApp messages, and ENF-recovered audio aligned to IST.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>Missing-timezone call:</span>
          <button
            type="button"
            onClick={() => setTzAssumeUtc((v) => !v)}
            className="pressable min-h-[34px] rounded border border-amber-400 bg-surface px-2.5 font-mono text-[11px] font-medium text-amber-950 hover:bg-amber-100"
          >
            {tzAssumeUtc ? "Previewing as UTC (+05:30 IST)" : "Previewing as local IST"}
          </button>
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter timeline by source">
          {(
            [
              ["ALL", "All sources"],
              ["BANK_CSV", "Bank"],
              ["CDR_CSV", "Calls"],
              ["WHATSAPP_TXT", "WhatsApp"],
              ["AUDIO_WAV", "Audio ENF"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={sourceFilter === key}
              onClick={() => setSourceFilter(key)}
              className={`pressable min-h-[40px] rounded-md px-3 text-xs font-medium sm:min-h-[34px] ${
                sourceFilter === key
                  ? "bg-accent text-white"
                  : "bg-canvas text-ink-secondary hover:bg-line"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by UTR, amount, or word…"
            aria-label="Search timeline events"
            className="w-full rounded-md border border-line-strong bg-surface py-1.5 pr-3 pl-8 text-base text-ink sm:text-xs"
          />
        </div>
      </div>

      {/* Timeline Table */}
      <div className="contain-scroll overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-line-strong text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
              <th className="py-2.5 pr-4">IST time</th>
              <th className="py-2.5 pr-4">Source</th>
              <th className="py-2.5">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-8 text-center text-xs text-ink-muted">
                  No timeline events match your current filter.
                </td>
              </tr>
            ) : (
              rows.map((ev) => {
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
                  <tr key={ev.event_id} className={isAmb ? "bg-amber-50/70" : "hover-surface"}>
                    <td className="py-2.5 pr-4 align-top font-mono text-[11.5px] whitespace-nowrap text-ink tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-ink-muted" />
                        {displayTime}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 align-top">
                      <span className="font-medium text-ink">
                        {humanizeFileType(ev.source_type as EvidenceFile["source_type"])}
                      </span>
                      <div className="font-mono text-[10.5px] text-ink-muted">
                        {ev.source_locator}
                      </div>
                    </td>
                    <td className="py-2.5 align-top text-xs leading-relaxed text-ink-secondary">
                      {ev.raw_excerpt}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
