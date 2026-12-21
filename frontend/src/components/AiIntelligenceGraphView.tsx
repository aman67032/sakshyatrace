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
    f.evidence_pointers.some((p) => p.locator.startsWith("image:ocr_"))
  ) {
    return "AI";
  }
  if (
    f.category === "CONTRADICTION" ||
    f.category === "UNVERIFIED_UTR" ||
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
  const svgHeight = Math.max(320, rowCount * 46 + 40);

  const filePos = new Map<string, { x: number; y: number }>();
  leftNodes.forEach((f, idx) => {
    const y = 30 + (idx / Math.max(1, leftNodes.length - 1)) * (svgHeight - 60);
    filePos.set(f.file_id, { x: 245, y });
  });

  const findingPos = new Map<string, { x: number; y: number; layer: "AI" | "LEDGER" | "SIGNAL" }>();
  rightNodes.forEach((f, idx) => {
    const y = 30 + (idx / Math.max(1, rightNodes.length - 1)) * (svgHeight - 60);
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
    layer === "AI" ? "#7C3AED" : layer === "LEDGER" ? "#B91C1C" : "#0F766E";

  const fillFor = (layer: "AI" | "LEDGER" | "SIGNAL") =>
    layer === "AI"
      ? "bg-purple-50 text-purple-950 border-purple-200"
      : layer === "LEDGER"
        ? "bg-red-50 text-red-950 border-red-200"
        : "bg-teal-50 text-teal-950 border-teal-200";

  return (
    <div className="flex flex-col gap-4">
      {/* Honest Hybrid AI Model Card */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-purple-950">
            <Brain className="h-4 w-4 text-purple-700" />
            Neural ML / AI Layer ({aiCount} leads)
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-purple-900">
            <strong>Tesseract v5 LSTM WASM OCR</strong> (text, UTR, invoice math) +{" "}
            <strong>Hinglish Intent Classifier</strong> (char 3–5-gram + word n-gram logistic model,
            5-fold CV macro-F1 <code>0.66</code> on synthetic corpus). Runs 100% locally — 0 API keys.
          </p>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-red-950">
            <GitMerge className="h-4 w-4 text-red-700" />
            Deterministic Ledger &amp; Rules ({ledgerCount})
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-red-900">
            Exact UTR cross-checks, missing-UTR gate, amount contradictions, coded slang uncertainty
            flagging, and CDR/chat timeline gaps. Zero hallucination risk.
          </p>
        </div>

        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-teal-950">
            <Cpu className="h-4 w-4 text-teal-700" />
            Signal &amp; Byte Forensics ({signalCount})
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-teal-900">
            50/100/150 Hz ENF Goertzel + phase-continuity analysis, MP4 GPS/encoder atom check, PDF
            FlateDecode metadata, and edge-normalized ELA / copy-move pixel checks.
          </p>
        </div>
      </div>

      {/* Interactive Cross-Source Evidence Correlation Graph */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-950">
              Cross-Source Evidence Correlation Graph
            </h2>
            <p className="text-xs text-slate-600">
              Every finding links directly to SHA-256-locked source files. Purple = AI lead · Red =
              Ledger contradiction/rule · Teal = Signal/byte forensics.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            {edges.length} verified source links
          </span>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 820 ${svgHeight}`}
            className="min-w-[680px] w-full rounded-lg border border-slate-200 bg-slate-50/60"
          >
            {/* Column Headers */}
            <text x="16" y="16" fontSize="10" fontWeight="700" fill="#475569">
              LOCKED EVIDENCE SOURCES (SHA-256)
            </text>
            <text x="540" y="16" fontSize="10" fontWeight="700" fill="#475569">
              AI LEADS &amp; FORENSIC FINDINGS
            </text>

            {/* Curved Edges */}
            {edges.map((e) => {
              const cx = (e.x1 + e.x2) / 2;
              return (
                <path
                  key={e.key}
                  d={`M ${e.x1} ${e.y1} C ${cx} ${e.y1}, ${cx} ${e.y2}, ${e.x2} ${e.y2}`}
                  fill="none"
                  stroke={strokeFor(e.layer)}
                  strokeWidth="1.8"
                  strokeOpacity="0.65"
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
                    rx="7"
                    fill="#FFFFFF"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  <text x="10" y="14" fontSize="10.5" fontWeight="700" fill="#0F172A">
                    {ef.file_id} · {ef.original_name.slice(0, 26)}
                  </text>
                  <text x="10" y="25" fontSize="9" fill="#64748B">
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
                    rx="7"
                    fill="#FFFFFF"
                    stroke={stroke}
                    strokeWidth="1.4"
                  />
                  <text x="10" y="14" fontSize="10.5" fontWeight="700" fill="#0F172A">
                    {h.badgeLabel}: {h.title.slice(0, 26)}
                  </text>
                  <text x="10" y="25" fontSize="9" fill="#475569">
                    {fnd.confidence} · {fnd.evidence_pointers.length} linked source(s)
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Clickable Mobile-Friendly Legend List */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {rightNodes.slice(0, 6).map((fnd) => {
            const layer = classifyLayer(fnd);
            const h = humanizeFinding(fnd);
            return (
              <button
                key={fnd.finding_id}
                type="button"
                onClick={() => onSelectFinding?.(fnd.finding_id)}
                className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold hover:opacity-85 ${fillFor(layer)}`}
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
