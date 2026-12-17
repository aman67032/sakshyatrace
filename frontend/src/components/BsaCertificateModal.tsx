"use client";

import React, { useState } from "react";
import { FileCheck2, Printer, ShieldCheck, X } from "lucide-react";
import type { EvidenceFile, Finding, ReviewDecision } from "@/lib/types";
import { formatReviewAction, humanizeFileType, humanizeFinding } from "@/lib/humanize";

interface BsaCertificateModalProps {
  open: boolean;
  onClose: () => void;
  mode: "CITIZEN_1930" | "POLICE_IO";
  caseId: string;
  files: EvidenceFile[];
  findings: Finding[];
  reviews?: ReviewDecision[];
  auditValid?: boolean;
  defaultReviewerId?: string;
}

export function BsaCertificateModal({
  open,
  onClose,
  mode,
  caseId,
  files,
  findings,
  reviews = [],
  auditValid = true,
  defaultReviewerId = "IO_ANALYST_01",
}: BsaCertificateModalProps) {
  const [declarantName, setDeclarantName] = useState(
    mode === "CITIZEN_1930" ? "" : defaultReviewerId
  );
  const [deviceDescription, setDeviceDescription] = useState(
    mode === "CITIZEN_1930"
      ? "Personal Smartphone / Web Portal Export (Lawful Owner & Custodian)"
      : "Forensic Workstation — Read-Only SHA-256 Vault Intake"
  );
  const [incidentSummary, setIncidentSummary] = useState("");

  if (!open) return null;

  const latestChainHash =
    reviews.length > 0 ? reviews[reviews.length - 1].entry_hash : "GENESIS_00000000";
  const nowIst =
    new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "medium",
    }) + " IST";

  const alertFindings = findings.filter((f) => f.is_alert);
  const controlFindings = findings.filter((f) => !f.is_alert);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="BSA 2023 Section 63(4) Statutory Certificate"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6"
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #bsa-statutory-print-root,
          #bsa-statutory-print-root * {
            visibility: visible !important;
          }
          #bsa-statutory-print-root {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 12mm !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        id="bsa-statutory-print-root"
        className="relative my-4 w-full max-w-4xl rounded-xl border border-slate-300 bg-white p-5 text-slate-900 shadow-2xl sm:p-8"
      >
        {/* Action Top Bar (hidden on print) */}
        <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-[#1F497D]" />
            <span className="text-sm font-bold text-slate-900">
              {mode === "CITIZEN_1930"
                ? "1930 Cybercrime Packet & BSA Sec. 63(4) Part-A Hash Certificate"
                : "BSA 2023 Sec. 63(4) Statutory Certificate (Part A & Part B)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16375F]"
            >
              <Printer className="h-4 w-4" />
              Print / Save Official PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close certificate preview"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Editable Fields Helper (hidden on print) */}
        <div className="no-print mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            {mode === "CITIZEN_1930"
              ? "Complainant / Device Owner Full Name"
              : "Investigating Officer / Examiner Name & Badge"}
            <input
              type="text"
              value={declarantName}
              onChange={(e) => setDeclarantName(e.target.value)}
              placeholder={
                mode === "CITIZEN_1930"
                  ? "Enter your full name before printing"
                  : "e.g. Insp. R. Sharma (Cyber Cell)"
              }
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal text-slate-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Device / Source System Specification
            <input
              type="text"
              value={deviceDescription}
              onChange={(e) => setDeviceDescription(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal text-slate-900"
            />
          </label>
          {mode === "CITIZEN_1930" && (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              Optional 1930 / cybercrime.gov.in Incident Note (Suspect phone / UPI ID / loss amount)
              <input
                type="text"
                value={incidentSummary}
                onChange={(e) => setIncidentSummary(e.target.value)}
                placeholder="e.g. Fake KYC refund call from +91-XXXXXXXXXX; disputed UPI receipt UTR..."
                className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal text-slate-900"
              />
            </label>
          )}
        </div>

        {/* Statutory Document Body */}
        <div className="border-2 border-slate-900 p-5 sm:p-7">
          <div className="border-b-2 border-slate-900 pb-3 text-center">
            <div className="text-[11px] font-bold tracking-wider text-slate-600 uppercase">
              THE SCHEDULE — BHARATIYA SAKSHYA ADHINIYAM (BSA), 2023
            </div>
            <h1 className="mt-1 font-serif text-lg font-bold text-slate-950 sm:text-xl">
              CERTIFICATE UNDER SECTION 63(4)(c) FOR ELECTRONIC RECORD INTEGRITY
            </h1>
            <div className="mt-1 font-mono text-xs text-slate-700">
              Case / Packet Ref: <strong>{caseId}</strong> · Generated: {nowIst}
            </div>
          </div>

          {/* PART A */}
          <section className="mt-4">
            <h2 className="bg-slate-900 px-2.5 py-1 text-xs font-bold tracking-wide text-white uppercase">
              PART A — Declaration of Custodian / Device Source &amp; Hash Schedule
            </h2>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-800">
              I,{" "}
              <strong className="underline">
                {declarantName.trim() || "[Name / Designation of Declarant]"}
              </strong>
              , affirm that the electronic record(s) listed below were produced/exported from{" "}
              <strong>{deviceDescription}</strong> under lawful control during regular operation,
              and their cryptographic <strong>SHA-256</strong> hash values were computed directly
              from the unaltered byte streams prior to submission:
            </p>

            {incidentSummary.trim() && (
              <div className="mt-2 rounded border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                <strong>Complainant Incident Summary (1930 NCRP):</strong> {incidentSummary}
              </div>
            )}

            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse border border-slate-400 text-left text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    <th className="border border-slate-400 px-2 py-1.5 font-bold">ID</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold">Artifact Name</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold">Record Class</th>
                    <th className="border border-slate-400 px-2 py-1.5 font-bold">
                      Cryptographic Hash (SHA-256)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((ef) => (
                    <tr key={ef.file_id} className="odd:bg-white even:bg-slate-50/60">
                      <td className="border border-slate-300 px-2 py-1.5 font-mono font-semibold">
                        {ef.file_id}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-medium">
                        {ef.original_name}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        {humanizeFileType(ef.source_type)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 break-all font-mono text-[10px]">
                        {ef.sha256_hash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Automated Triage & Source-Linked Findings */}
          <section className="mt-5">
            <h2 className="bg-slate-900 px-2.5 py-1 text-xs font-bold tracking-wide text-white uppercase">
              {mode === "CITIZEN_1930"
                ? "Automated Pre-Filing Discrepancy & Tamper Summary (For 1930 / Police IO)"
                : "PART B — Forensic Cross-Modal Findings & Hash-Chained Examiner Log"}
            </h2>

            <div className="mt-2.5 space-y-2 text-xs">
              {alertFindings.length === 0 ? (
                <p className="text-slate-700">
                  No high-risk tamper or ledger contradiction flags triggered across the hashed files.
                </p>
              ) : (
                alertFindings.map((f) => {
                  const h = humanizeFinding(f);
                  return (
                    <div key={f.finding_id} className="border border-slate-300 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          [{f.finding_id}] {h.title}
                        </span>
                        <span className="font-mono text-[10.5px] font-semibold text-slate-700">
                          Confidence: {f.confidence}
                          {f.review_decision
                            ? ` · IO Action: ${formatReviewAction(f.review_decision.action)}`
                            : ""}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-700">{f.summary}</p>
                      <div className="mt-1 font-mono text-[10px] text-slate-600">
                        Cited Proof:{" "}
                        {f.evidence_pointers
                          .map((p) => `${p.original_name}@${p.locator} [SHA256:${p.sha256.slice(0, 12)}…]`)
                          .join("  |  ")}
                      </div>
                    </div>
                  );
                })
              )}

              {controlFindings.length > 0 && (
                <div className="border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">
                  <strong>Benign / Inconclusive Guardrails Preserved ({controlFindings.length}):</strong>{" "}
                  {controlFindings.map((c) => `${c.finding_id} (${c.category})`).join(", ")} — not
                  escalated as false positives.
                </div>
              )}
            </div>

            {mode === "POLICE_IO" && (
              <div className="mt-3 rounded border border-slate-400 bg-slate-50 p-2.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                    Append-Only Review Chain Integrity:{" "}
                    {auditValid ? "VERIFIED (UNBROKEN)" : "TAMPER DETECTED"}
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-700">
                    Decisions Logged: {reviews.length}
                  </span>
                </div>
                <div className="mt-1 break-all font-mono text-[10px] text-slate-600">
                  Chain Root: GENESIS_00000000 → Latest Entry Hash: {latestChainHash}
                </div>
              </div>
            )}

            {mode === "CITIZEN_1930" && (
              <div className="mt-3 rounded border border-slate-400 bg-slate-50 p-2.5 text-[11px] text-slate-800">
                <strong>Next Step for Cyber Fraud Reporting (India):</strong> Call{" "}
                <strong>1930</strong> immediately within the golden hour and upload this PDF packet +
                original unedited files at <strong>https://cybercrime.gov.in</strong> so the
                Investigating Officer can verify the Part-A SHA-256 hashes above.
              </div>
            )}
          </section>

          {/* Signature Block */}
          <div className="mt-6 grid grid-cols-2 gap-6 border-t border-slate-400 pt-4 text-xs">
            <div>
              <div className="font-bold text-slate-900">
                {mode === "CITIZEN_1930"
                  ? "Signature of Complainant / Device Custodian (Part A)"
                  : "Signature of Investigating Officer / Custodian"}
              </div>
              <div className="mt-6 border-t border-dashed border-slate-400 pt-1 text-[11px] text-slate-600">
                {declarantName.trim() || "Name & Date"}
              </div>
            </div>
            <div>
              <div className="font-bold text-slate-900">
                {mode === "CITIZEN_1930"
                  ? "Receiving Police Station / Cyber Cell Verification (Part B)"
                  : "Forensic Examiner / BSA Sec. 63(4) Hash Verification"}
              </div>
              <div className="mt-6 border-t border-dashed border-slate-400 pt-1 text-[11px] text-slate-600">
                Hash Method: FIPS 180-4 SHA-256 · SakshyaTrace Forensic Engine
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
