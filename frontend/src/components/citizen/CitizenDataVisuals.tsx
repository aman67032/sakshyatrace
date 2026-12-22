"use client";

import React, { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { EvidenceFile, Finding } from "@/lib/types";
import type { PcmEnfAnalysis } from "@/lib/forensicScanner";
import { humanizeFileType, humanizeFinding } from "@/lib/humanize";

export type CheckDomain =
  | "Amount vs Bank"
  | "Document / PDF"
  | "AI / Edit Marker"
  | "Chat & Safety"
  | "Audio Signal"
  | "Video Check";

export const ALL_CHECK_DOMAINS: CheckDomain[] = [
  "Amount vs Bank",
  "Document / PDF",
  "AI / Edit Marker",
  "Chat & Safety",
  "Audio Signal",
  "Video Check",
];

export function mapFindingToDomain(f: Finding): CheckDomain {
  const c = f.category;
  if (c === "CONTRADICTION" || c === "UNVERIFIED_UTR" || c === "INVOICE_MATH_MISMATCH") {
    return "Amount vs Bank";
  }
  if (c === "AI_PROVENANCE_INDICATOR" || c === "PIXEL_FORENSIC_ANOMALY") {
    return "AI / Edit Marker";
  }
  if (c === "METADATA_TAMPER") {
    const isImg =
      f.finding_id.startsWith("FND-IMG-") ||
      f.evidence_pointers.some((p) => p.locator.startsWith("image:"));
    return isImg ? "AI / Edit Marker" : "Document / PDF";
  }
  if (c.startsWith("ENF_")) return "Audio Signal";
  if (
    c === "EVIDENCE_FIREWALL_ALERT" ||
    c === "AI_SEMANTIC_LEAD" ||
    c === "CODED_SLANG_CLAIM" ||
    c === "TIMELINE_GAP" ||
    c === "AMBIGUOUS_TZ"
  ) {
    return "Chat & Safety";
  }
  if (f.evidence_pointers.some((p) => p.original_name.match(/\.(mp4|mov|webm)$/i))) {
    return "Video Check";
  }
  if (f.evidence_pointers.some((p) => p.original_name.match(/\.(jpg|jpeg|png)$/i))) {
    return "AI / Edit Marker";
  }
  return "Document / PDF";
}

export function citizenPlainCopy(f: Finding): {
  headline: string;
  explanation: string;
  badge: string;
  tone: "alert" | "review" | "info";
} {
  const h = humanizeFinding(f);
  const m = f.metadata || {};

  if (f.category === "AI_PROVENANCE_INDICATOR") {
    const signals = Array.isArray(m.ai_signals) ? (m.ai_signals as string[]) : [];
    const hasGoogle = signals.some((s) => /google|gemini|imagen|synthid/i.test(s));
    return {
      headline: hasGoogle
        ? "This image carries a Google AI creation or edit marker"
        : "This image carries an AI creation or edit marker",
      explanation:
        "Metadata embedded inside this file indicates an AI tool was used. Compare the payment details directly with your bank app.",
      badge: "AI marker",
      tone: "alert",
    };
  }
  if (
    f.category === "BENIGN_REENCODE_WARNING" &&
    f.evidence_pointers.some((p) => p.locator.startsWith("image:"))
  ) {
    return {
      headline: "Original camera details were removed (normal on WhatsApp)",
      explanation:
        "WhatsApp and screenshots remove camera info automatically. This alone does not prove editing — and does not guarantee authenticity.",
      badge: "Normal notice",
      tone: "info",
    };
  }
  if (f.category === "ENF_SPLICE_DETECTED") {
    return {
      headline: h.title.replace("50 Hz ENF discontinuity", "Possible cut or pause in audio"),
      explanation:
        "The faint background electricity hum jumps abruptly here. A cut, recorder pause, or network drop can cause this — have an examiner review it.",
      badge: "Audio check",
      tone: "alert",
    };
  }
  if (f.category === "EVIDENCE_FIREWALL_ALERT") {
    return {
      headline: "Hidden or disguised content found inside this file",
      explanation: h.subtitle,
      badge: "Safety alert",
      tone: "alert",
    };
  }

  return {
    headline: h.title,
    explanation: h.subtitle,
    badge: h.badgeLabel,
    tone: f.is_alert ? (f.confidence === "UNCERTAIN" ? "review" : "alert") : "info",
  };
}

interface CitizenSummaryRingProps {
  flaggedCount: number;
  reviewCount: number;
  infoCount: number;
}

export function CitizenSummaryRing({
  flaggedCount,
  reviewCount,
  infoCount,
}: CitizenSummaryRingProps) {
  const total = flaggedCount + reviewCount + infoCount;
  const r = 46;
  const c = 2 * Math.PI * r;

  const segments = useMemo(() => {
    if (total === 0) return [];
    const raw = [
      { key: "flagged", label: "Flagged", count: flaggedCount, color: "#991b1b" },
      { key: "review", label: "Needs check", count: reviewCount, color: "#1a3e6f" },
      { key: "info", label: "Normal / Info", count: infoCount, color: "#0f172a" },
    ].filter((s) => s.count > 0);
    let offset = 0;
    return raw.map((s) => {
      const len = (s.count / total) * c;
      const out = { ...s, len, offset };
      offset += len;
      return out;
    });
  }, [flaggedCount, reviewCount, infoCount, total, c]);

  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex h-[120px] w-[120px] shrink-0 items-center justify-center">
        <svg
          viewBox="0 0 120 120"
          className="h-full w-full -rotate-90"
          role="img"
          aria-label="Scan check breakdown"
        >
          <circle cx="60" cy="60" r={r} fill="none" stroke="#f1f5f9" strokeWidth="13" />
          {segments.map((seg) => (
            <circle
              key={seg.key}
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="13"
              strokeDasharray={`${seg.len.toFixed(2)} ${(c - seg.len).toFixed(2)}`}
              strokeDashoffset={(-seg.offset).toFixed(2)}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-semibold text-[#0b0b0b] tabular-nums">
            {total}
          </span>
          <span className="text-[10.5px] text-[#475569]">findings</span>
        </div>
      </div>

      <div className="flex w-full flex-1 flex-col gap-2.5 sm:pl-4">
        <div className="text-xs font-semibold text-[#0f172a]">Check Distribution</div>
        {[
          { label: "Flagged", count: flaggedCount, bar: "bg-[#991b1b]", text: "text-[#991b1b]" },
          { label: "Needs check", count: reviewCount, bar: "bg-[#1a3e6f]", text: "text-[#1a3e6f]" },
          { label: "Normal / Info", count: infoCount, bar: "bg-[#0f172a]", text: "text-[#0f172a]" },
        ].map((row) => {
          const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
          return (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#334155]">
                  <span className={`h-2 w-2 rounded-sm ${row.bar}`} />
                  {row.label}
                </span>
                <span className={`font-mono text-[11px] font-medium tabular-nums ${row.text}`}>
                  {row.count} ({pct}%)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#f1f5f9]">
                <div className={`h-full rounded-sm ${row.bar}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface CitizenCategoryBarsProps {
  findings: Finding[];
  activeDomain: CheckDomain | null;
  onSelectDomain: (domain: CheckDomain | null) => void;
}

export function CitizenCategoryBars({
  findings,
  activeDomain,
  onSelectDomain,
}: CitizenCategoryBarsProps) {
  const rows = useMemo(() => {
    const map = new Map<CheckDomain, { total: number; flagged: number; review: number }>();
    for (const d of ALL_CHECK_DOMAINS) {
      map.set(d, { total: 0, flagged: 0, review: 0 });
    }
    for (const f of findings) {
      const dom = mapFindingToDomain(f);
      const cur = map.get(dom)!;
      cur.total += 1;
      if (f.is_alert && f.confidence !== "UNCERTAIN") cur.flagged += 1;
      else if (f.is_alert) cur.review += 1;
    }
    return ALL_CHECK_DOMAINS.map((domain) => ({ domain, ...map.get(domain)! }));
  }, [findings]);

  const maxTotal = Math.max(1, ...rows.map((r) => r.total));

  return (
    <div className="rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[#0f172a]">Results by Check Area</h3>
        {activeDomain && (
          <button
            type="button"
            onClick={() => onSelectDomain(null)}
            className="text-[11px] font-medium text-[#1a3e6f] hover:underline"
          >
            Clear filter
          </button>
        )}
      </div>

      <div className="space-y-2">
        {rows.map((r) => {
          const isSelected = activeDomain === r.domain;
          const totalPct = r.total > 0 ? (r.total / maxTotal) * 100 : 0;
          const flaggedPct = r.flagged > 0 ? (r.flagged / maxTotal) * 100 : 0;
          const reviewPct = r.review > 0 ? ((r.flagged + r.review) / maxTotal) * 100 : 0;
          const statusPill =
            r.flagged > 0
              ? {
                  label: `${r.flagged} flagged`,
                  cls: "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]",
                }
              : r.review > 0
                ? {
                    label: `${r.review} check`,
                    cls: "border-[#1a3e6f]/30 bg-[#e8eff7] text-[#1a3e6f]",
                  }
                : r.total > 0
                  ? {
                      label: `${r.total} info`,
                      cls: "border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]",
                    }
                  : {
                      label: "No hits",
                      cls: "border-[#cbd5e1] bg-[#ffffff] text-[#475569]",
                    };
          return (
            <button
              key={r.domain}
              type="button"
              disabled={r.total === 0}
              onClick={() => onSelectDomain(isSelected ? null : r.domain)}
              className={`block w-full rounded-md border px-3 py-2 text-left transition-colors ${
                isSelected
                  ? "border-[#1a3e6f] bg-[#e8eff7]"
                  : r.total > 0
                    ? "border-transparent hover:border-[#cbd5e1] hover:bg-[#f1f5f9]/60"
                    : "border-transparent opacity-60 cursor-default"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#0f172a]">{r.domain}</span>
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums ${statusPill.cls}`}
                >
                  {statusPill.label}
                </span>
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-sm bg-[#f1f5f9]">
                {r.total > 0 && (
                  <div
                    className="absolute inset-y-0 left-0 rounded-sm bg-[#94a3b8]"
                    style={{ width: `${totalPct}%` }}
                  />
                )}
                {r.review > 0 && (
                  <div
                    className="absolute inset-y-0 left-0 rounded-sm bg-[#1a3e6f]"
                    style={{ width: `${reviewPct}%` }}
                  />
                )}
                {r.flagged > 0 && (
                  <div
                    className="absolute inset-y-0 left-0 rounded-sm bg-[#991b1b]"
                    style={{ width: `${flaggedPct}%` }}
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface CitizenFileMatrixProps {
  files: EvidenceFile[];
  findings: Finding[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
}

export function CitizenFileMatrix({
  files,
  findings,
  selectedFileId,
  onSelectFile,
}: CitizenFileMatrixProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const map = new Map<string, { total: number; flagged: number; review: number }>();
    for (const f of files) map.set(f.file_id, { total: 0, flagged: 0, review: 0 });
    for (const fnd of findings) {
      const seen = new Set<string>();
      for (const ptr of fnd.evidence_pointers) {
        if (seen.has(ptr.file_id)) continue;
        seen.add(ptr.file_id);
        const cur = map.get(ptr.file_id) ?? { total: 0, flagged: 0, review: 0 };
        cur.total += 1;
        if (fnd.is_alert && fnd.confidence !== "UNCERTAIN") cur.flagged += 1;
        else if (fnd.is_alert) cur.review += 1;
        map.set(ptr.file_id, cur);
      }
    }
    return map;
  }, [files, findings]);

  const copyHash = async (id: string, hash: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-[#cbd5e1] bg-[#ffffff]">
      <div className="flex items-center justify-between border-b border-[#cbd5e1] px-4 py-3">
        <h3 className="text-xs font-semibold text-[#0f172a]">Scanned Files ({files.length})</h3>
        {selectedFileId && (
          <button
            type="button"
            onClick={() => onSelectFile(null)}
            className="text-[11px] font-medium text-[#1a3e6f] hover:underline"
          >
            Show all
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#cbd5e1] bg-[#f1f5f9] text-[11px] font-medium text-[#475569]">
              <th className="px-4 py-2">File</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Checks</th>
              <th className="px-4 py-2 text-right">SHA-256</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#cbd5e1]">
            {files.map((ef) => {
              const st = stats.get(ef.file_id) ?? { total: 0, flagged: 0, review: 0 };
              const active = selectedFileId === ef.file_id;
              const statusBadge =
                st.flagged > 0
                  ? {
                      text: `${st.flagged} Flagged`,
                      cls: "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]",
                    }
                  : st.review > 0
                    ? {
                        text: `${st.review} Check`,
                        cls: "border-[#1a3e6f]/30 bg-[#e8eff7] text-[#1a3e6f]",
                      }
                    : st.total > 0
                      ? {
                          text: "Info only",
                          cls: "border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]",
                        }
                      : {
                          text: "Clean",
                          cls: "border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]",
                        };
              return (
                <tr
                  key={ef.file_id}
                  onClick={() => onSelectFile(active ? null : ef.file_id)}
                  className={`cursor-pointer transition-colors ${
                    active ? "bg-[#e8eff7]" : "hover:bg-[#f1f5f9]/60"
                  }`}
                >
                  <td
                    className="max-w-[220px] truncate px-4 py-2.5 font-medium text-[#0f172a]"
                    title={ef.original_name}
                  >
                    {ef.original_name}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-[#334155]">
                    {humanizeFileType(ef.source_type)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={`inline-flex rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${statusBadge.cls}`}
                    >
                      {statusBadge.text}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-[#334155]">
                    {st.total}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={(e) => copyHash(ef.file_id, ef.sha256_hash, e)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#475569] hover:text-[#1a3e6f]"
                      title={ef.sha256_hash}
                    >
                      <span>{ef.sha256_hash.slice(0, 10)}</span>
                      {copiedId === ef.file_id ? (
                        <Check className="h-3 w-3 text-[#0f172a]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface CitizenEnfTraceProps {
  fileName: string;
  analysis: PcmEnfAnalysis;
}

export function CitizenEnfTrace({ fileName, analysis }: CitizenEnfTraceProps) {
  const width = 660;
  const height = 200;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const geometry = useMemo(() => {
    const times = analysis.timesSec;
    const freqs = analysis.freqsHz50Scale;
    if (times.length === 0 || freqs.length === 0) return null;
    const minF = Math.min(...freqs) - 0.008;
    const maxF = Math.max(...freqs) + 0.008;
    const spanF = Math.max(maxF - minF, 0.02);
    const maxT = Math.max(times[times.length - 1] || 1, 1);
    const toX = (t: number) => padL + (t / maxT) * plotW;
    const toY = (f: number) => padT + (1 - (f - minF) / spanF) * plotH;
    const points = times.map((t, i) => `${toX(t).toFixed(1)},${toY(freqs[i]).toFixed(1)}`).join(" ");
    return {
      points,
      yTicks: [minF, (minF + maxF) / 2, maxF],
      xTicks: [0, maxT / 2, maxT],
      toX,
      toY,
    };
  }, [analysis.freqsHz50Scale, analysis.timesSec, plotH, plotW]);

  const badge = !analysis.reliable
    ? { label: "Inconclusive", cls: "border-[#1a3e6f]/30 bg-[#e8eff7] text-[#1a3e6f]" }
    : analysis.splices.length > 0
      ? {
          label: `${analysis.splices.length} Candidate Break${analysis.splices.length === 1 ? "" : "s"}`,
          cls: "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]",
        }
      : { label: "Consistent", cls: "border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]" };

  return (
    <div className="rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-[#0f172a]">{fileName}</div>
          <div className="mt-0.5 font-mono text-[11px] text-[#475569] tabular-nums">
            {analysis.gridFamilyHz ? `${analysis.gridFamilyHz} Hz grid` : "No grid lock"} ·{" "}
            {analysis.harmonicUsedHz} Hz · SNR {analysis.snrDbMedian.toFixed(1)} dB
          </div>
        </div>
        <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
          {badge.label}
        </span>
      </div>

      {geometry ? (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full min-w-[420px]"
            role="img"
            aria-label={`Audio frequency trace for ${fileName}`}
          >
            {geometry.yTicks.map((val, i) => {
              const y = geometry.toY(val);
              return (
                <g key={i}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke="#cbd5e1"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="10"
                    fill="#475569"
                    fontFamily="ui-monospace, monospace"
                  >
                    {val.toFixed(2)}
                  </text>
                </g>
              );
            })}
            {geometry.xTicks.map((val, i) => (
              <text
                key={i}
                x={geometry.toX(val)}
                y={height - 8}
                textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
                fontSize="10"
                fill="#475569"
                fontFamily="ui-monospace, monospace"
              >
                {Math.round(val)}s
              </text>
            ))}
            {analysis.splices.map((sp, i) => {
              const x = geometry.toX(sp.cutSec);
              return (
                <g key={i}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="#991b1b"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={x + 4}
                    y={padT + 11}
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#991b1b"
                    fontFamily="ui-monospace, monospace"
                  >
                    {sp.cutSec.toFixed(1)}s
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke={analysis.reliable ? "#0f172a" : "#94a3b8"}
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={geometry.points}
            />
          </svg>
        </div>
      ) : (
        <div className="rounded-md bg-[#f1f5f9] px-3 py-6 text-center text-xs text-[#475569]">
          No reliable background hum trace extracted.
        </div>
      )}
    </div>
  );
}
