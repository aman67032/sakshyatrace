"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FileSpreadsheet,
  FileAudio,
  MessageSquare,
  Plus,
  Check,
  X,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import type { CasePayload, Finding, ReviewDecision } from "@/lib/types";
import { getOtherSideForFinding } from "@/lib/claimLedger";

interface Props {
  data: CasePayload;
  busy: boolean;
  onReview: (
    findingId: string,
    decision: ReviewDecision["action"],
    reason?: string
  ) => Promise<void>;
  onUploadClick: () => void;
}

function fileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv")) {
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#334155]" />;
  }
  if (lower.endsWith(".wav") || lower.endsWith(".mp3")) {
    return <FileAudio className="h-4 w-4 shrink-0 text-[#334155]" />;
  }
  if (lower.includes("whatsapp") || lower.endsWith(".txt")) {
    return <MessageSquare className="h-4 w-4 shrink-0 text-[#334155]" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-[#1a3e6f]" />;
}

export function CalmWorkbenchTriage({ data, busy, onReview, onUploadClick }: Props) {
  const files = data.evidence_files ?? [];
  const findings = data.findings ?? [];

  const [expandedFiles, setExpandedFiles] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    files.forEach((f, idx) => {
      init[f.file_id] = idx < 2;
    });
    return init;
  });

  const [selectedId, setSelectedId] = useState<string>(findings[0]?.finding_id ?? "");
  const [proofOpen, setProofOpen] = useState(false);

  const reviewByFinding = useMemo(() => {
    const map = new Map<string, string>();
    (data.reviews ?? []).forEach((r) => {
      map.set(r.finding_id, r.action);
    });
    return map;
  }, [data.reviews]);

  const findingsByFile = useMemo(() => {
    const map = new Map<string, Finding[]>();
    files.forEach((f) => map.set(f.file_id, []));
    findings.forEach((item) => {
      const fId = item.evidence_pointers?.[0]?.file_id ?? files[0]?.file_id;
      if (!fId) return;
      if (!map.has(fId)) map.set(fId, []);
      map.get(fId)!.push(item);
    });
    return map;
  }, [files, findings]);

  const selectedIndex = Math.max(
    0,
    findings.findIndex((f) => f.finding_id === selectedId)
  );
  const selected = findings[selectedIndex] ?? null;
  const selectedDecision = selected
    ? reviewByFinding.get(selected.finding_id) ?? selected.review_decision?.action
    : undefined;
  const selectedFile = selected
    ? files.find((f) => f.file_id === selected.evidence_pointers?.[0]?.file_id) ?? files[0]
    : null;

  const formatCategory = (cat: string) =>
    cat
      .toLowerCase()
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");

  const formatDecision = (action: string) => {
    if (action === "CONFIRMED") return "Confirmed";
    if (action === "REJECTED_FALSE_ALARM") return "Rejected";
    if (action === "DISMISSED_BENIGN") return "Dismissed";
    if (action === "MARKED_INCONCLUSIVE") return "Inconclusive";
    if (action === "EDITED") return "Edited";
    return action;
  };

  const isConfirmedDecision = (action?: string) => action === "CONFIRMED";
  const isRejectedDecision = (action?: string) =>
    action === "REJECTED_FALSE_ALARM" || action === "DISMISSED_BENIGN";

  const toggleFile = (fileId: string) => {
    setExpandedFiles((prev) => ({ ...prev, [fileId]: !prev[fileId] }));
  };

  const handleNext = () => {
    if (findings.length === 0) return;
    const nextIdx = (selectedIndex + 1) % findings.length;
    setSelectedId(findings[nextIdx].finding_id);
    setProofOpen(false);
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[310px_1fr]">
      {/* Left Panel: Case -> File -> Problem tree */}
      <aside className="flex flex-col rounded-lg border border-[#cbd5e1] bg-[#ffffff]">
        <div className="border-b border-[#cbd5e1] px-4 py-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
            {data.case_id}
          </div>
          <div className="mt-0.5 text-sm font-bold text-[#0b0b0b]">
            Files &amp; Problems ({findings.length})
          </div>
        </div>

        <div className="flex-1 divide-y divide-[#cbd5e1]/70 overflow-y-auto">
          {files.map((file) => {
            const items = findingsByFile.get(file.file_id) ?? [];
            const isOpen = !!expandedFiles[file.file_id];
            return (
              <div key={file.file_id} className="px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => toggleFile(file.file_id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
                  )}
                  {fileIcon(file.original_name)}
                  <span className="flex-1 truncate font-mono text-[11.5px]">
                    {file.original_name}
                  </span>
                  {items.length > 0 && (
                    <span className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#334155]">
                      {items.length}
                    </span>
                  )}
                </button>

                {isOpen && items.length > 0 && (
                  <div className="mt-1 ml-6 flex flex-col gap-1 pb-1.5">
                    {items.map((f) => {
                      const active = selected?.finding_id === f.finding_id;
                      const dec = reviewByFinding.get(f.finding_id) ?? f.review_decision?.action;
                      return (
                        <button
                          key={f.finding_id}
                          type="button"
                          onClick={() => {
                            setSelectedId(f.finding_id);
                            setProofOpen(false);
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                            active
                              ? "bg-[#1a3e6f] text-[#ffffff]"
                              : "text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                          }`}
                        >
                          <span className="line-clamp-2 font-medium leading-snug">
                            {formatCategory(f.category)}
                          </span>
                          {dec ? (
                            <span
                              className={`shrink-0 rounded-[4px] px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                active
                                  ? "bg-[#ffffff]/20 text-[#ffffff]"
                                  : isConfirmedDecision(dec)
                                    ? "border border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]"
                                    : isRejectedDecision(dec)
                                      ? "border border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                                      : "bg-[#e8eff7] text-[#1a3e6f]"
                              }`}
                            >
                              {isConfirmedDecision(dec) ? "OK" : isRejectedDecision(dec) ? "NO" : "REV"}
                            </span>
                          ) : f.is_alert ? (
                            <span
                              aria-label="Alert"
                              className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-[2px] ${
                                active ? "bg-[#ffffff]" : "bg-[#991b1b]"
                              }`}
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-[#cbd5e1] p-3">
          <button
            type="button"
            onClick={onUploadClick}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[#cbd5e1] bg-[#e9edf2] px-3 py-2 text-xs font-semibold text-[#334155] transition-colors hover:border-[#1a3e6f] hover:text-[#1a3e6f]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add evidence file</span>
          </button>
        </div>
      </aside>

      {/* Right Panel: Priority Decision Surface */}
      <section className="flex flex-col rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-6 sm:p-8">
        {!selected ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center text-sm text-[#475569]">
            Select a problem from the file tree on the left to review it.
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-6">
            {/* Status pill + Bold problem title */}
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                    selectedDecision
                      ? isRejectedDecision(selectedDecision)
                        ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                        : "border-[#cbd5e1] bg-[#f1f5f9] text-[#0f172a]"
                      : selected.is_alert
                        ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                        : "border-[#cbd5e1] bg-[#e8eff7] text-[#1a3e6f]"
                  }`}
                >
                  {selectedDecision
                    ? `Reviewed: ${formatDecision(selectedDecision)}`
                    : selected.is_alert
                      ? "Alert"
                      : "Needs review"}
                </span>
                <span className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] px-2 py-0.5 font-mono text-[11px] font-medium text-[#334155]">
                  {selected.confidence}
                </span>
                {selectedFile && (
                  <span className="font-mono text-xs text-[#475569]">
                    {selectedFile.original_name}
                  </span>
                )}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-[#0b0b0b] sm:text-3xl">
                {formatCategory(selected.category)}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#334155]">
                {selected.summary || "Compare the two interpretations below and record your decision."}
              </p>
            </div>

            {/* Option A vs Option B ("The Other Side" competing hypothesis) */}
            {(() => {
              const otherSide = getOtherSideForFinding(selected);
              return (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-[#cbd5e1] bg-[#f1f5f9]/70 p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#0f172a]">
                      Option A · Confirm Lead
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-[#0b0b0b]">
                      Confirm as suspicious
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      Keep this finding flagged as an issue to include in the final BSA draft report.
                    </p>
                    <p className="mt-2 font-mono text-[10.5px] text-[#475569]">
                      DECISION_SUPPORT_ONLY · human sign-off required
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#cbd5e1] bg-[#e9edf2]/70 p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#991b1b]">
                      Option B · The Other Side
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-[#0b0b0b]">
                      Reject / Benign Alternative
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {otherSide.alternative_explanations[0] ?? otherSide.evidence_against_alert}
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-[#475569]">
                      <strong className="text-[#0b0b0b]">Lawful verification:</strong>{" "}
                      {otherSide.lawful_next_step}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Primary Confirm / Reject + Next buttons (>=44px height) */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(selected.finding_id, "CONFIRMED")}
                className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#0f172a] px-5 text-sm font-semibold text-[#ffffff] transition-colors hover:bg-[#0b0b0b] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>Confirm</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(selected.finding_id, "REJECTED_FALSE_ALARM")}
                className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#991b1b] bg-[#fef2f2] px-5 text-sm font-semibold text-[#991b1b] transition-colors hover:bg-[#991b1b] hover:text-[#ffffff] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                <span>Reject</span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                className="pressable ml-auto inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#cbd5e1] bg-[#ffffff] px-5 text-sm font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            {/* Collapsed Technical proof drawer */}
            <div className="mt-auto border-t border-[#cbd5e1] pt-4">
              <button
                type="button"
                onClick={() => setProofOpen((v) => !v)}
                aria-expanded={proofOpen}
                className="inline-flex min-h-[36px] items-center gap-2 text-xs font-semibold text-[#334155] hover:text-[#0f172a]"
              >
                <ShieldCheck className="h-4 w-4 text-[#1a3e6f]" />
                <span>Technical proof</span>
                {proofOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>

              {proofOpen && (
                <div className="mt-3 rounded-md border border-[#cbd5e1] bg-[#f1f5f9]/60 p-4 font-mono text-[11px] text-[#334155]">
                  <div className="mb-1 text-[#475569]">Finding ID</div>
                  <div className="mb-3 break-all text-[#0f172a]">{selected.finding_id}</div>
                  {selectedFile?.sha256_hash && (
                    <>
                      <div className="mb-1 text-[#475569]">SHA-256 File Fingerprint</div>
                      <div className="break-all text-[#0f172a]">{selectedFile.sha256_hash}</div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
