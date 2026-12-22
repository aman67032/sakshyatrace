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
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#2c3e4e]" />;
  }
  if (lower.endsWith(".wav") || lower.endsWith(".mp3")) {
    return <FileAudio className="h-4 w-4 shrink-0 text-[#2c3e4e]" />;
  }
  if (lower.includes("whatsapp") || lower.endsWith(".txt")) {
    return <MessageSquare className="h-4 w-4 shrink-0 text-[#2c3e4e]" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-[#2d120d]" />;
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
      <aside className="flex flex-col rounded-lg border border-[#bfcfde] bg-[#fffdf7]">
        <div className="border-b border-[#bfcfde] px-4 py-3">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#536575]">
            {data.case_id}
          </div>
          <div className="mt-0.5 text-sm font-bold text-[#0b0b0b]">
            Files &amp; Problems ({findings.length})
          </div>
        </div>

        <div className="flex-1 divide-y divide-[#bfcfde]/70 overflow-y-auto">
          {files.map((file) => {
            const items = findingsByFile.get(file.file_id) ?? [];
            const isOpen = !!expandedFiles[file.file_id];
            return (
              <div key={file.file_id} className="px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => toggleFile(file.file_id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-semibold text-[#081825] transition-colors hover:bg-[#eef3f7]"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#536575]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#536575]" />
                  )}
                  {fileIcon(file.original_name)}
                  <span className="flex-1 truncate font-mono text-[11.5px]">
                    {file.original_name}
                  </span>
                  {items.length > 0 && (
                    <span className="rounded-md border border-[#bfcfde] bg-[#eef3f7] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#2c3e4e]">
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
                              ? "bg-[#2d120d] text-[#fffdf7]"
                              : "text-[#2c3e4e] hover:bg-[#eef3f7] hover:text-[#081825]"
                          }`}
                        >
                          <span className="line-clamp-2 font-medium leading-snug">
                            {formatCategory(f.category)}
                          </span>
                          {dec ? (
                            <span
                              className={`shrink-0 rounded-[4px] px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                active
                                  ? "bg-[#fffdf7]/20 text-[#fffdf7]"
                                  : isConfirmedDecision(dec)
                                    ? "border border-[#bfcfde] bg-[#eef3f7] text-[#081825]"
                                    : isRejectedDecision(dec)
                                      ? "border border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
                                      : "bg-[#f2e8e5] text-[#2d120d]"
                              }`}
                            >
                              {isConfirmedDecision(dec) ? "OK" : isRejectedDecision(dec) ? "NO" : "REV"}
                            </span>
                          ) : f.is_alert ? (
                            <span
                              aria-label="Alert"
                              className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-[2px] ${
                                active ? "bg-[#fffdf7]" : "bg-[#940400]"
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

        <div className="border-t border-[#bfcfde] p-3">
          <button
            type="button"
            onClick={onUploadClick}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[#bfcfde] bg-[#fff8e6] px-3 py-2 text-xs font-semibold text-[#2c3e4e] transition-colors hover:border-[#2d120d] hover:text-[#2d120d]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add evidence file</span>
          </button>
        </div>
      </aside>

      {/* Right Panel: Priority Decision Surface */}
      <section className="flex flex-col rounded-lg border border-[#bfcfde] bg-[#fffdf7] p-6 sm:p-8">
        {!selected ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center text-sm text-[#536575]">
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
                        ? "border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
                        : "border-[#bfcfde] bg-[#eef3f7] text-[#081825]"
                      : selected.is_alert
                        ? "border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
                        : "border-[#bfcfde] bg-[#f2e8e5] text-[#2d120d]"
                  }`}
                >
                  {selectedDecision
                    ? `Reviewed: ${formatDecision(selectedDecision)}`
                    : selected.is_alert
                      ? "Alert"
                      : "Needs review"}
                </span>
                <span className="rounded-md border border-[#bfcfde] bg-[#eef3f7] px-2 py-0.5 font-mono text-[11px] font-medium text-[#2c3e4e]">
                  {selected.confidence}
                </span>
                {selectedFile && (
                  <span className="font-mono text-xs text-[#536575]">
                    {selectedFile.original_name}
                  </span>
                )}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-[#0b0b0b] sm:text-3xl">
                {formatCategory(selected.category)}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#2c3e4e]">
                {selected.summary || "Compare the two interpretations below and record your decision."}
              </p>
            </div>

            {/* Option A vs Option B ("The Other Side" competing hypothesis) */}
            {(() => {
              const otherSide = getOtherSideForFinding(selected);
              return (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-[#bfcfde] bg-[#eef3f7]/70 p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#081825]">
                      Option A · Confirm Lead
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-[#0b0b0b]">
                      Confirm as suspicious
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#2c3e4e]">
                      Keep this finding flagged as an issue to include in the final BSA draft report.
                    </p>
                    <p className="mt-2 font-mono text-[10.5px] text-[#536575]">
                      DECISION_SUPPORT_ONLY · human sign-off required
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#bfcfde] bg-[#fff8e6]/70 p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#940400]">
                      Option B · The Other Side
                    </div>
                    <div className="mt-1.5 text-base font-semibold text-[#0b0b0b]">
                      Reject / Benign Alternative
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#2c3e4e]">
                      {otherSide.alternative_explanations[0] ?? otherSide.evidence_against_alert}
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-[#536575]">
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
                className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#081825] px-5 text-sm font-semibold text-[#fffdf7] transition-colors hover:bg-[#0b0b0b] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>Confirm</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onReview(selected.finding_id, "REJECTED_FALSE_ALARM")}
                className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#940400] bg-[#f9e6e5] px-5 text-sm font-semibold text-[#940400] transition-colors hover:bg-[#940400] hover:text-[#fffdf7] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                <span>Reject</span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                className="pressable ml-auto inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#bfcfde] bg-[#fffdf7] px-5 text-sm font-semibold text-[#081825] transition-colors hover:bg-[#eef3f7]"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            {/* Collapsed Technical proof drawer */}
            <div className="mt-auto border-t border-[#bfcfde] pt-4">
              <button
                type="button"
                onClick={() => setProofOpen((v) => !v)}
                aria-expanded={proofOpen}
                className="inline-flex min-h-[36px] items-center gap-2 text-xs font-semibold text-[#2c3e4e] hover:text-[#081825]"
              >
                <ShieldCheck className="h-4 w-4 text-[#2d120d]" />
                <span>Technical proof</span>
                {proofOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>

              {proofOpen && (
                <div className="mt-3 rounded-md border border-[#bfcfde] bg-[#eef3f7]/60 p-4 font-mono text-[11px] text-[#2c3e4e]">
                  <div className="mb-1 text-[#536575]">Finding ID</div>
                  <div className="mb-3 break-all text-[#081825]">{selected.finding_id}</div>
                  {selectedFile?.sha256_hash && (
                    <>
                      <div className="mb-1 text-[#536575]">SHA-256 File Fingerprint</div>
                      <div className="break-all text-[#081825]">{selectedFile.sha256_hash}</div>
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
