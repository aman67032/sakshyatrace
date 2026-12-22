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
      {/* Top Integrity & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#bfcfde] bg-[#fffdf7] p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold text-[#081825]">
              Verification Dossier ({caseId})
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${
                auditValid
                  ? "border-[#bfcfde] bg-[#eef3f7] text-[#081825]"
                  : "border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
              }`}
            >
              {auditValid ? (
                <ShieldCheck className="h-3.5 w-3.5 text-[#081825]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-[#940400]" />
              )}
              {auditValid ? "Hash chain valid" : "Hash chain tampered"}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#2c3e4e] tabular-nums">
            {metrics.reviewed_count} of {metrics.findings_count} issues verified ·{" "}
            {metrics.source_linkage_pct.toFixed(0)}% linked to SHA-256 vault files (BSA 2023 Sec. 63 workflow · Draft template, Target design for automated filing).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCertOpen(true)}
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#2d120d] px-4 text-xs font-medium text-[#fffdf7] hover:bg-[#1f0c09]"
          >
            <FileCheck2 className="h-4 w-4" />
            BSA Sec. 63(4) Certificate (PDF)
          </button>
          <a
            href="/api/audit/export"
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#8fa9c2] bg-[#fffdf7] px-3.5 text-xs font-medium text-[#2c3e4e] hover:bg-[#eef3f7] hover:text-[#081825]"
          >
            <Download className="h-4 w-4" />
            JSON dossier
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={onRerunClick}
            className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#8fa9c2] bg-[#fffdf7] px-3.5 text-xs font-medium text-[#2c3e4e] hover:bg-[#eef3f7] hover:text-[#081825] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
            Reset &amp; re-run
          </button>
        </div>
      </div>

      {/* Chain-of-Custody Decision Ledger */}
      <div className="overflow-hidden rounded-lg border border-[#bfcfde] bg-[#fffdf7]">
        <div className="border-b border-[#bfcfde] px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[#081825] tabular-nums">
            Recorded investigator decisions ({reviews.length})
          </h3>
        </div>
        {reviews.length === 0 ? (
          <p className="px-5 py-6 text-xs text-[#2c3e4e]">
            No decisions recorded yet. Go to the Issues tab and confirm or dismiss any finding to
            start the hash-chained audit trail.
          </p>
        ) : (
          <div className="divide-y divide-[#bfcfde]">
            {reviews
              .slice()
              .reverse()
              .map((rev) => (
                <div key={rev.decision_id} className="px-5 py-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#081825]">
                      {titleById.get(rev.finding_id) ?? rev.finding_id}
                    </span>
                    <span className="rounded border border-[#bfcfde] bg-[#f2e8e5] px-2 py-0.5 font-medium text-[#2d120d]">
                      {formatReviewAction(rev.action)}
                    </span>
                  </div>
                  <p className="mt-1 text-[#2c3e4e]">
                    Reviewer: <span className="font-mono text-[#081825]">{rev.reviewer_id}</span> · Note: {rev.note}
                  </p>
                  <div className="mt-1.5 break-all font-mono text-[10.5px] text-[#536575] tabular-nums">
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
