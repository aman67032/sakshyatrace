"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  FileSearch,
  History,
  Info,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { EnfPlotData, Finding, ReviewDecision } from "@/lib/types";
import { EnfChart } from "@/components/EnfChart";

interface SourceInspectorProps {
  finding: Finding | null;
  enfPlot: EnfPlotData | null;
  reviews: ReviewDecision[];
  auditValid: boolean;
  onSubmitReview: (
    findingId: string,
    reviewerId: string,
    action: ReviewDecision["action"],
    note: string
  ) => Promise<void>;
}

export function SourceInspector({
  finding,
  enfPlot,
  reviews,
  auditValid,
  onSubmitReview,
}: SourceInspectorProps) {
  const [reviewerId, setReviewerId] = useState("IO_ANALYST_01");
  const [note, setNote] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showEnfAlways, setShowEnfAlways] = useState(false);
  const reviewerInputRef = useRef<HTMLInputElement>(null);

  if (!finding) {
    return (
      <aside className="rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4 text-xs text-[#334155]">
        Select a finding from the triage list to inspect its raw evidence pointers.
      </aside>
    );
  }

  const isEnfFinding = finding.category.startsWith("ENF_");

  const handleAction = async (action: ReviewDecision["action"]) => {
    if (!reviewerId.trim()) {
      setFieldError("Enter your reviewer badge ID before saving a decision.");
      reviewerInputRef.current?.focus();
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    try {
      await onSubmitReview(finding.finding_id, reviewerId.trim(), action, note);
      setNote("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      aria-label="Source inspector"
      className="flex flex-col gap-4 rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSearch className="h-4 w-4 text-[#1a3e6f]" strokeWidth={1.75} />
          <h2 className="text-sm font-semibold text-[#0f172a]">Source inspector</h2>
        </div>
        {enfPlot && !isEnfFinding && (
          <button
            type="button"
            onClick={() => setShowEnfAlways((v) => !v)}
            className="min-h-[32px] rounded-md border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#1a3e6f] hover:bg-[#e8eff7]"
          >
            {showEnfAlways ? "Hide ENF graph" : "Show ENF graph"}
          </button>
        )}
      </div>

      {/* Finding Summary */}
      <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-semibold text-[#1a3e6f]">
            {finding.finding_id}
          </span>
          <span className="text-[11px] font-medium text-[#334155]">
            {finding.confidence.toLowerCase()} confidence
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[#0f172a]">{finding.summary}</p>
        {finding.uncertainty_reason && (
          <div className="mt-2 flex items-start gap-2 rounded-md border border-[#cbd5e1] bg-[#e8eff7] p-2 text-[11px] text-[#1a3e6f]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1a3e6f]" strokeWidth={1.75} />
            <span>{finding.uncertainty_reason}</span>
          </div>
        )}
      </div>

      {/* Vault-Verified Evidence Pointers */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-[#334155]">
          Linked evidence ({finding.evidence_pointers.length})
        </h3>
        {finding.evidence_pointers.map((ptr, idx) => (
          <div
            key={idx}
            className="rounded-md border border-[#cbd5e1] bg-[#ffffff] p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-semibold text-[#0f172a]">{ptr.original_name}</span>
              <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#0f172a]">
                {ptr.locator}
              </span>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-md border border-[#cbd5e1] bg-[#e9edf2] p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[#0f172a]">
              {ptr.raw_excerpt}
            </pre>
            <div className="mt-1.5 font-mono text-[10.5px] text-[#475569] tabular-nums">
              SHA-256: {ptr.sha256.slice(0, 20)}…
            </div>
          </div>
        ))}
      </div>

      {enfPlot && (isEnfFinding || showEnfAlways) && <EnfChart data={enfPlot} />}

      {/* Human Verification Form */}
      <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#0f172a]">Human verification</span>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
              auditValid ? "text-[#0f172a]" : "text-[#991b1b]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            {auditValid ? "Chain valid" : "Chain tampered"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <div>
            <label
              htmlFor="reviewer-id-input"
              className="mb-1 block text-[11px] font-medium text-[#334155]"
            >
              Reviewer badge ID
            </label>
            <input
              ref={reviewerInputRef}
              id="reviewer-id-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={reviewerId}
              onChange={(e) => {
                setReviewerId(e.target.value);
                if (fieldError) setFieldError(null);
              }}
              aria-invalid={fieldError ? "true" : undefined}
              className="w-full rounded-md border border-[#94a3b8] bg-[#ffffff] px-2.5 py-1.5 font-mono text-base text-[#0f172a] sm:text-xs"
            />
            {fieldError && (
              <p role="alert" className="mt-1 text-[11px] font-medium text-[#991b1b]">
                {fieldError}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="verification-note-input"
              className="mb-1 block text-[11px] font-medium text-[#334155]"
            >
              Verification note (optional)
            </label>
            <input
              id="verification-note-input"
              type="text"
              autoComplete="off"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Checked bank row 6 and audio trace"
              className="w-full rounded-md border border-[#94a3b8] bg-[#ffffff] px-2.5 py-1.5 text-base text-[#0f172a] placeholder:text-[#475569] sm:text-xs"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleAction("CONFIRMED")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[#1a3e6f] px-3 py-1.5 text-xs font-semibold text-[#ffffff] hover:bg-[#122d52] disabled:opacity-50 sm:min-h-[34px]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
            {submitting ? "Saving…" : "Confirm lead"}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleAction("REJECTED_FALSE_ALARM")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-2.5 py-1.5 text-xs font-semibold text-[#991b1b] hover:bg-[#e8eff7] disabled:opacity-50 sm:min-h-[34px]"
          >
            <XCircle className="h-3.5 w-3.5 text-[#991b1b]" strokeWidth={1.75} />
            False alarm
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleAction("DISMISSED_BENIGN")}
            className="min-h-[44px] rounded-md border border-[#94a3b8] bg-[#ffffff] px-2.5 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#e9edf2] disabled:opacity-50 sm:min-h-[34px]"
          >
            Dismiss benign
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleAction("MARKED_INCONCLUSIVE")}
            className="min-h-[44px] rounded-md border border-[#1a3e6f]/30 bg-[#e8eff7] px-2.5 py-1.5 text-xs font-semibold text-[#1a3e6f] hover:bg-[#e8d9d4] disabled:opacity-50 sm:min-h-[34px]"
          >
            Mark inconclusive
          </button>
        </div>
      </div>

      {/* Hash-Chained Audit Log */}
      <div className="rounded-md border border-[#cbd5e1] bg-[#ffffff] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
          <History className="h-3.5 w-3.5 text-[#1a3e6f]" strokeWidth={1.75} />
          Audit chain ({reviews.length} {reviews.length === 1 ? "entry" : "entries"})
        </div>
        {reviews.length === 0 ? (
          <p className="text-[11px] text-[#334155]">
            No decisions recorded yet. Save a verification above to start the SHA-256 chain.
          </p>
        ) : (
          <div className="contain-scroll flex max-h-36 flex-col gap-1.5 overflow-y-auto">
            {reviews
              .slice()
              .reverse()
              .map((rev) => (
                <div
                  key={rev.decision_id}
                  className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0f172a]">
                      {rev.finding_id} · {rev.action.replaceAll("_", " ").toLowerCase()}
                    </span>
                    <span className="font-mono text-[10px] text-[#334155]">{rev.reviewer_id}</span>
                  </div>
                  <div className="truncate font-mono text-[10px] text-[#475569] tabular-nums">
                    hash {rev.entry_hash.slice(0, 16)}… · prev {rev.prev_hash.slice(0, 10)}…
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </aside>
  );
}
