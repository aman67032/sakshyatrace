"use client";

import React, { useState } from "react";
import { Download, FileCheck2, RefreshCw, ShieldCheck, ShieldAlert } from "lucide-react";
import type { CaseMetrics, EvidenceFile, Finding, ReviewDecision } from "@/lib/types";
import { formatReviewAction, humanizeFinding } from "@/lib/humanize";
import { BsaCertificateModal } from "@/components/BsaCertificateModal";

interface AuditReportViewProps {
  caseId: string;
  auditValid: boolean;
  metrics: CaseMetrics;
  files: EvidenceFile[];
  findings: Finding[];
  reviews: ReviewDecision[];
  reviewerId: string;
  busy: boolean;
  onRerunClick: () => void;
}

export function AuditReportView({
  caseId,
  auditValid,
  metrics,
  files,
  findings,
  reviews,
  reviewerId,
  busy,
  onRerunClick,
}: AuditReportViewProps) {
  const [certOpen, setCertOpen] = useState(false);
  const titleById = new Map(findings.map((f) => [f.finding_id, humanizeFinding(f).title]));

  return (
    <div className="flex flex-col gap-5">
      {/* Top Integrity & Export Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Verification Dossier ({caseId})
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                auditValid ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"
              }`}
            >
              {auditValid ? (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-red-700" />
              )}
              {auditValid ? "Hash chain valid" : "Hash chain tampered"}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            {metrics.reviewed_count} of {metrics.findings_count} issues verified ·{" "}
            {metrics.source_linkage_pct.toFixed(0)}% linked to SHA-256 vault files (BSA 2023 Sec. 63 workflow).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCertOpen(true)}
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16375F]"
          >
            <FileCheck2 className="h-4 w-4" />
            BSA Sec. 63(4) Certificate (PDF)
          </button>
          <a
            href="/api/audit/export"
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            JSON dossier
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={onRerunClick}
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
            Reset &amp; re-run
          </button>
        </div>
      </div>

      {/* Decision History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-slate-900">
          Recorded investigator decisions ({reviews.length})
        </h3>
        {reviews.length === 0 ? (
          <p className="mt-2 text-xs text-slate-600">
            No decisions recorded yet. Go to the Issues tab and confirm or dismiss any finding to
            start the hash-chained audit trail.
          </p>
        ) : (
          <div className="mt-3 flex flex-col gap-2.5">
            {reviews
              .slice()
              .reverse()
              .map((rev) => (
                <div
                  key={rev.decision_id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {titleById.get(rev.finding_id) ?? rev.finding_id}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-semibold text-[#1F497D]">
                      {formatReviewAction(rev.action)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">
                    Reviewer: <span className="font-mono">{rev.reviewer_id}</span> · Note: {rev.note}
                  </p>
                  <div className="mt-1.5 break-all font-mono text-[10.5px] text-slate-500 tabular-nums">
                    Entry hash: {rev.entry_hash} (prev: {rev.prev_hash.slice(0, 14)}…)
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      <BsaCertificateModal
        open={certOpen}
        onClose={() => setCertOpen(false)}
        mode="POLICE_IO"
        caseId={caseId}
        files={files}
        findings={findings}
        reviews={reviews}
        auditValid={auditValid}
        defaultReviewerId={reviewerId}
      />
    </div>
  );
}
