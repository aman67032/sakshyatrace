"use client";

import React from "react";
import { Brain, Cpu, GitMerge, ShieldCheck } from "lucide-react";
import type { EvidenceFile, Finding } from "@/lib/types";
import { humanizeFileType, humanizeFinding } from "@/lib/humanize";

interface AiIntelligenceGraphViewProps {
  files: EvidenceFile[];
  findings: Finding[];
  onSelectFinding?: (findingId: string) => void;
}

function classifyLayer(f: Finding): "AI" | "LEDGER" | "SIGNAL" {
  if (
    f.category === "AI_SEMANTIC_LEAD" ||
    f.category === "INVOICE_MATH_MISMATCH" ||
    f.category === "PLAYBOOK_STAGE_SIGNAL" ||
    f.category === "EVIDENCE_FIREWALL_ALERT" ||
    f.evidence_pointers.some((p) => p.locator.startsWith("image:ocr_"))
  ) {
    return "AI";
  }
  if (
    f.category === "CONTRADICTION" ||
    f.category === "UNVERIFIED_UTR" ||
    f.category === "MONEY_TRAIL_HOLD" ||
    f.category === "MISSING_EXPECTED_EVIDENCE" ||
    f.category === "CODED_SLANG_CLAIM" ||
    f.category === "TIMELINE_GAP" ||
    f.category === "AMBIGUOUS_TZ"
  ) {
    return "LEDGER";
  }
  return "SIGNAL";
}

export function AiIntelligenceGraphView({
  files,
  findings,
  onSelectFinding,
}: AiIntelligenceGraphViewProps) {
  const leftNodes = files.slice(0, 12);
  const rightNodes = findings.slice(0, 14);
  const rowCount = Math.max(leftNodes.length, rightNodes.length, 4);
  const headerTopPad = 42;
  const svgHeight = Math.max(360, rowCount * 46 + 76);

  const filePos = new Map<string, { x: number; y: number }>();
  leftNodes.forEach((f, idx) => {
    const y = headerTopPad + 20 + (idx / Math.max(1, leftNodes.length - 1)) * (svgHeight - headerTopPad - 52);
    filePos.set(f.file_id, { x: 245, y });
  });

  const findingPos = new Map<string, { x: number; y: number; layer: "AI" | "LEDGER" | "SIGNAL" }>();
  rightNodes.forEach((f, idx) => {
    const y = headerTopPad + 20 + (idx / Math.max(1, rightNodes.length - 1)) * (svgHeight - headerTopPad - 52);
    findingPos.set(f.finding_id, { x: 540, y, layer: classifyLayer(f) });
  });

  const edges: Array<{
    key: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    layer: "AI" | "LEDGER" | "SIGNAL";
  }> = [];

  for (const fnd of rightNodes) {
    const dst = findingPos.get(fnd.finding_id);
    if (!dst) continue;
    for (const ptr of fnd.evidence_pointers) {
      const src = filePos.get(ptr.file_id);
      if (!src) continue;
      edges.push({
        key: `${ptr.file_id}-${fnd.finding_id}-${ptr.locator}`,
        x1: src.x,
        y1: src.y,
        x2: dst.x,
        y2: dst.y,
        layer: dst.layer,
      });
    }
  }

  const aiCount = findings.filter((f) => classifyLayer(f) === "AI").length;
  const ledgerCount = findings.filter((f) => classifyLayer(f) === "LEDGER").length;
  const signalCount = findings.filter((f) => classifyLayer(f) === "SIGNAL").length;

  const strokeFor = (layer: "AI" | "LEDGER" | "SIGNAL") =>
    layer === "AI" ? "#1A3E6F" : layer === "LEDGER" ? "#B91C1C" : "#0E6B7E";

  const fillFor = (layer: "AI" | "LEDGER" | "SIGNAL") =>
    layer === "AI"
      ? "bg-accent-soft text-accent border-[#C7D5E8]"
      : layer === "LEDGER"
        ? "bg-red-50 text-red-900 border-red-200"
        : "bg-teal-50 text-teal-900 border-teal-200";

  return (
    <div className="flex flex-col gap-4">
      {/* Flat Hairline-Divided Hybrid Model Legend */}
      <div className="grid grid-cols-1 divide-y divide-line overflow-hidden rounded-lg border border-line-strong bg-surface md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <span className="h-2.5 w-2.5 rounded-xs bg-accent" aria-hidden="true" />
            <Brain className="h-3.5 w-3.5 text-accent" />
            Local ML / OCR ({aiCount})
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
            Tesseract v5 LSTM WASM OCR (text, UTR, invoice math) + Hinglish intent logistic model
            (5-fold CV macro-F1 <code className="font-mono">0.66</code> on synthetic corpus). Zero
            API keys.
          </p>
        </div>

        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#B91C1C]" aria-hidden="true" />
            <GitMerge className="h-3.5 w-3.5 text-red-700" />
            Ledger &amp; Rules ({ledgerCount})
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
            Exact UTR cross-checks, missing-UTR gate, amount contradictions, coded slang uncertainty
            flagging, and CDR/chat timeline gaps.
          </p>
        </div>

        <div className="p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0E6B7E]" aria-hidden="true" />
            <Cpu className="h-3.5 w-3.5 text-[#0E6B7E]" />
            Signal &amp; Byte Forensics ({signalCount})
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
            50/100/150 Hz ENF Goertzel + phase-continuity analysis, MP4 GPS/encoder atom check, PDF
            FlateDecode metadata, and edge-normalized ELA pixel checks.
          </p>
        </div>
      </div>

      {/* Interactive Cross-Source Evidence Correlation Graph */}
      <div className="rounded-lg border border-line-strong bg-surface p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Cross-Source Evidence Correlation Graph
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Every finding links directly to SHA-256-locked source files. Navy = ML/OCR · Crimson =
              Ledger rule · Teal = Signal/byte forensics.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-ink-muted tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            {edges.length} source links
          </span>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 820 ${svgHeight}`}
            className="min-w-[680px] w-full rounded-md border border-line bg-subtle"
          >
            {/* Column Headers */}
            <text x="16" y="24" fontSize="10" fontWeight="600" fill="#5B6574">
              LOCKED EVIDENCE SOURCES (SHA-256)
            </text>
            <text x="540" y="24" fontSize="10" fontWeight="600" fill="#5B6574">
              FINDINGS &amp; FORENSIC LEADS
            </text>
            <line x1="16" y1="33" x2="804" y2="33" stroke="#E3E6EB" strokeWidth="1" />

            {/* Curved Edges */}
            {edges.map((e) => {
              const cx = (e.x1 + e.x2) / 2;
              return (
                <path
                  key={e.key}
                  d={`M ${e.x1} ${e.y1} C ${cx} ${e.y1}, ${cx} ${e.y2}, ${e.x2} ${e.y2}`}
                  fill="none"
                  stroke={strokeFor(e.layer)}
                  strokeWidth="1.6"
                  strokeOpacity="0.6"
                />
              );
            })}

            {/* Left Nodes: Evidence Files */}
            {leftNodes.map((ef) => {
              const pos = filePos.get(ef.file_id)!;
              return (
                <g key={ef.file_id} transform={`translate(16, ${pos.y - 16})`}>
                  <rect
                    width="229"
                    height="32"
                    rx="5"
                    fill="#FFFFFF"
                    stroke="#CDD3DC"
                    strokeWidth="1"
                  />
                  <text x="10" y="14" fontSize="10.5" fontWeight="600" fill="#0F172A">
                    {ef.file_id} · {ef.original_name.slice(0, 26)}
                  </text>
                  <text x="10" y="25" fontSize="9.5" fill="#5B6574">
                    {humanizeFileType(ef.source_type)} · {ef.sha256_hash.slice(0, 10)}…
                  </text>
                </g>
              );
            })}

            {/* Right Nodes: Findings */}
            {rightNodes.map((fnd) => {
              const pos = findingPos.get(fnd.finding_id)!;
              const h = humanizeFinding(fnd);
              const stroke = strokeFor(pos.layer);
              return (
                <g
                  key={fnd.finding_id}
                  transform={`translate(540, ${pos.y - 16})`}
                  onClick={() => onSelectFinding?.(fnd.finding_id)}
                  className={onSelectFinding ? "cursor-pointer" : undefined}
                >
                  <rect
                    width="264"
                    height="32"
                    rx="5"
                    fill="#FFFFFF"
                    stroke={stroke}
                    strokeWidth="1.35"
                  />
                  <text x="10" y="14" fontSize="10.5" fontWeight="600" fill="#0F172A">
                    {h.badgeLabel}: {h.title.slice(0, 26)}
                  </text>
                  <text x="10" y="25" fontSize="9.5" fill="#475569">
                    {fnd.confidence} · {fnd.evidence_pointers.length} linked source(s)
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Clickable Mobile-Friendly Quick Jump Row */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {rightNodes.slice(0, 6).map((fnd) => {
            const layer = classifyLayer(fnd);
            const h = humanizeFinding(fnd);
            return (
              <button
                key={fnd.finding_id}
                type="button"
                onClick={() => onSelectFinding?.(fnd.finding_id)}
                className={`pressable min-h-[34px] rounded-md border px-2.5 py-1 text-[11px] font-medium hover:opacity-90 ${fillFor(layer)}`}
              >
                {h.badgeLabel} ({fnd.confidence})
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
