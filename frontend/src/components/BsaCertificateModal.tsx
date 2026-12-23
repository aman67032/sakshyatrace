"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileCheck2, Plus, Printer, ShieldCheck, X } from "lucide-react";
import type { EvidenceFile, Finding, ReviewDecision } from "@/lib/types";
import { formatReviewAction, humanizeFileType, humanizeFinding } from "@/lib/humanize";

interface CustodyEvent {
  at: string;
  actor: string;
  action: string;
  location: string;
  prev_hash: string;
  entry_hash: string;
}

const GENESIS = "GENESIS_00000000";

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const ACQUISITION_METHODS = [
  "",
  "Logical export by device owner (screenshot / app export / bank portal download)",
  "Forensic logical acquisition (ADB / vendor tool) with source hash",
  "Physical / full file-system image behind hardware write-blocker",
  "Received via email / messaging from third party (origin unverified)",
];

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
  const [custodianName, setCustodianName] = useState("");
  const [custodianRole, setCustodianRole] = useState(
    mode === "CITIZEN_1930"
      ? "Complainant / Lawful Device Owner"
      : "Seizing Officer / Evidence Custodian"
  );
  const [deviceMakeModel, setDeviceMakeModel] = useState(
    mode === "CITIZEN_1930"
      ? "Personal Smartphone / Bank Web Portal"
      : "Forensic Acquisition Workstation (Write-Protected Intake)"
  );
  const [deviceSerialImei, setDeviceSerialImei] = useState("");
  const [acquisitionSource, setAcquisitionSource] = useState(
    mode === "CITIZEN_1930"
      ? "Direct Export from Complainant Device / Official Bank Portal"
      : "Seized Media / Complainant Submission Logged on Intake"
  );
  const [expertName, setExpertName] = useState(mode === "POLICE_IO" ? defaultReviewerId : "");
  const [expertQualification, setExpertQualification] = useState(
    mode === "POLICE_IO" ? "Digital Forensics Examiner / Investigating Officer" : ""
  );
  const [incidentSummary, setIncidentSummary] = useState("");
  const [acquiredAt, setAcquiredAt] = useState("");
  const [acquiredBy, setAcquiredBy] = useState("");
  const [acquisitionMethod, setAcquisitionMethod] = useState("");
  const [sourceHashNote, setSourceHashNote] = useState("");
  const [custody, setCustody] = useState<CustodyEvent[]>([]);
  const [evActor, setEvActor] = useState("");
  const [evAction, setEvAction] = useState("Sealed and handed over");
  const [evLocation, setEvLocation] = useState("");
  const [digest, setDigest] = useState("");

  const particulars = {
    schema: "sakshyatrace.bsa63.particulars/1",
    case_id: caseId,
    mode,
    hash_algorithm: "SHA-256 (FIPS 180-4)",
    part_a: {
      custodian_name: custodianName.trim(),
      custodian_role: custodianRole.trim(),
      device_make_model_os: deviceMakeModel.trim(),
      device_serial_imei: deviceSerialImei.trim(),
      acquisition_origin: acquisitionSource.trim(),
      acquired_at: acquiredAt,
      acquired_by: acquiredBy.trim(),
      acquisition_method: acquisitionMethod,
      source_side_hash_note: sourceHashNote.trim(),
    },
    part_b: { expert_name: expertName.trim(), expert_qualification: expertQualification.trim() },
    records: files.map((f) => ({ id: f.file_id, name: f.original_name, sha256: f.sha256_hash })),
    custody_chain: custody,
    examiner_chain_head: reviews.length > 0 ? reviews[reviews.length - 1].entry_hash : GENESIS,
  };
  const particularsJson = JSON.stringify(particulars);

  useEffect(() => {
    let live = true;
    sha256Hex(particularsJson).then((h) => {
      if (live) setDigest(h);
    });
    return () => {
      live = false;
    };
  }, [particularsJson]);

  const missing: string[] = [];
  if (!custodianName.trim()) missing.push("Part A: custodian name");
  if (!deviceMakeModel.trim()) missing.push("Sec. 63(2): device make/model/OS");
  if (!deviceSerialImei.trim()) missing.push("Device serial / IMEI");
  if (!acquiredAt) missing.push("Acquisition date/time");
  if (!acquiredBy.trim()) missing.push("Acquired by (person)");
  if (!acquisitionMethod) missing.push("Acquisition method");
  if (files.length === 0) missing.push("At least one scheduled record");
  if (mode === "POLICE_IO") {
    if (!expertName.trim()) missing.push("Part B: expert name");
    if (!expertQualification.trim()) missing.push("Part B: expert qualification");
    if (custody.length === 0) missing.push("Custody chain: at least one transfer/seal entry");
  }
  const weakOrigin = acquisitionMethod.startsWith("Received via");

  const addCustody = async () => {
    if (!evActor.trim()) return;
    const prev = custody.length ? custody[custody.length - 1].entry_hash : GENESIS;
    const at = new Date().toISOString();
    const body = { at, actor: evActor.trim(), action: evAction.trim(), location: evLocation.trim(), prev_hash: prev };
    const entry_hash = await sha256Hex(JSON.stringify(body));
    setCustody([...custody, { ...body, entry_hash }]);
    setEvActor("");
    setEvLocation("");
  };

  const downloadParticulars = () => {
    const blob = new Blob([JSON.stringify({ ...particulars, particulars_sha256: digest }, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${caseId}_bsa63_particulars_${digest.slice(0, 12)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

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
      aria-label="BSA 2023 Section 63(4) Statutory Schedule Worksheet"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0f172a]/65 p-3 sm:p-6"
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
            padding: 10mm !important;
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
        className="relative my-4 w-full max-w-4xl rounded-lg border border-[#94a3b8] bg-[#F4F1EA] p-5 text-[#0B1F3B] sm:p-8"
      >
        {/* Action Bar */}
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#BFD3E6] pb-4">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-[#0B1F3B]" />
            <span className="text-sm font-bold text-[#0B1F3B]">
              {mode === "CITIZEN_1930"
                ? "1930 Packet & BSA Sec. 63(4) Schedule Worksheet (Part A)"
                : "BSA 2023 Sec. 63(4) Statutory Schedule Worksheet (Part A & Part B)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-4 py-2 text-xs font-semibold text-[#ffffff] hover:bg-[#14325B]"
            >
              <Printer className="h-4 w-4" />
              Print / Save Worksheet PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close certificate preview"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#94a3b8] text-[#223854] hover:bg-[#E5EEF6]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Legal Non-Self-Admitting Warning */}
        <div className="no-print mb-4 flex items-start gap-2 rounded-md border border-[#1a3e6f]/30 bg-[#BFD3E6] p-3 text-xs text-[#0B1F3B]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3B]" />
          <div>
            <strong>Statutory Notice (BSA 2023 Sec. 63(4)):</strong> Software hash computation alone
            does <strong>not</strong> make an electronic record automatically admissible, nor does
            SHA-256 prove pre-acquisition origin authenticity. Complete the device/custody
            particulars below and execute physical or DSC signatures for{" "}
            <strong>Part A (Custodian)</strong> and <strong>Part B (Expert)</strong>.
          </div>
        </div>

        <div className="no-print mb-4 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] p-3 text-xs text-[#991b1b]">
          <strong>STATUS: UNSIGNED DRAFT (Target design for automated filing).</strong> This worksheet is not a Sec. 63(4) certificate until
          Part A and Part B are executed by the named persons (DSC or wet signature). SakshyaTrace does
          not sign on anyone&apos;s behalf.
        </div>

        {/* Prescribed Schedule Particulars Form (hidden on print) */}
        <div className="no-print mb-6 grid grid-cols-1 gap-3 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] p-3.5 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Part A — Custodian / Device Owner Name
            <input
              type="text"
              value={custodianName}
              onChange={(e) => setCustodianName(e.target.value)}
              placeholder="Full name of person in lawful control of device"
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Part A — Designation / Relation to Device
            <input
              type="text"
              value={custodianRole}
              onChange={(e) => setCustodianRole(e.target.value)}
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Device Make, Model &amp; OS (Sec. 63(2) Particulars)
            <input
              type="text"
              value={deviceMakeModel}
              onChange={(e) => setDeviceMakeModel(e.target.value)}
              placeholder="e.g. Samsung Galaxy S23 (Android 15) / Dell Latitude Win 11"
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Device Serial / IMEI / MAC / Account Identifier
            <input
              type="text"
              value={deviceSerialImei}
              onChange={(e) => setDeviceSerialImei(e.target.value)}
              placeholder="e.g. IMEI 35XXXXXXXXXXXXX or Host Serial"
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854] sm:col-span-2">
            Chain-of-Custody Acquisition Method &amp; Source Origin
            <input
              type="text"
              value={acquisitionSource}
              onChange={(e) => setAcquisitionSource(e.target.value)}
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Acquisition date &amp; time
            <input
              type="datetime-local"
              value={acquiredAt}
              onChange={(e) => setAcquiredAt(e.target.value)}
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
            Acquired by (name / badge no.)
            <input
              type="text"
              value={acquiredBy}
              onChange={(e) => setAcquiredBy(e.target.value)}
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854] sm:col-span-2">
            Acquisition method (determines how strongly origin can be defended)
            <select
              value={acquisitionMethod}
              onChange={(e) => setAcquisitionMethod(e.target.value)}
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            >
              {ACQUISITION_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m || "— select —"}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854] sm:col-span-2">
            Source-side hash / tool note (hash taken on the device or write-blocker BEFORE copying, if any)
            <input
              type="text"
              value={sourceHashNote}
              onChange={(e) => setSourceHashNote(e.target.value)}
              placeholder="e.g. write-blocker model, SHA-256 of image (leave blank if none exists)"
              className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
            />
          </label>
          {mode === "POLICE_IO" && (
            <>
              <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
                Part B — Certifying Expert / Examiner Name &amp; ID
                <input
                  type="text"
                  value={expertName}
                  onChange={(e) => setExpertName(e.target.value)}
                  className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854]">
                Part B — Expert Qualification / Unit / FSL Lab
                <input
                  type="text"
                  value={expertQualification}
                  onChange={(e) => setExpertQualification(e.target.value)}
                  className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
                />
              </label>
            </>
          )}
          {mode === "CITIZEN_1930" && (
            <label className="flex flex-col gap-1 text-xs font-semibold text-[#223854] sm:col-span-2">
              1930 / cybercrime.gov.in Incident Note (Suspect handle / UPI ID / disputed amount)
              <input
                type="text"
                value={incidentSummary}
                onChange={(e) => setIncidentSummary(e.target.value)}
                placeholder="e.g. Disputed UPI UTR... from +91-XXXXXXXXXX"
                className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2.5 py-1.5 text-xs font-normal text-[#0B1F3B]"
              />
            </label>
          )}
        </div>

        {/* Chain of custody + completeness (hidden on print; custody table prints below) */}
        <div className="no-print mb-6 rounded-md border border-[#BFD3E6] bg-[#e9edf2] p-3.5 text-xs">
          <div className="font-bold text-[#0B1F3B]">Chain of custody (hash-linked, append-only)</div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input value={evActor} onChange={(e) => setEvActor(e.target.value)} placeholder="Person / badge" className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2 py-1.5 text-[#0B1F3B]" />
            <input value={evAction} onChange={(e) => setEvAction(e.target.value)} placeholder="Action" className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2 py-1.5 text-[#0B1F3B]" />
            <input value={evLocation} onChange={(e) => setEvLocation(e.target.value)} placeholder="Place" className="rounded border border-[#94a3b8] bg-[#F4F1EA] px-2 py-1.5 text-[#0B1F3B]" />
            <button type="button" onClick={addCustody} className="inline-flex items-center justify-center gap-1 rounded bg-[#0f172a] px-3 py-1.5 font-semibold text-[#ffffff] hover:bg-[#0B1F3B]">
              <Plus className="h-3.5 w-3.5" /> Log transfer
            </button>
          </div>
          {weakOrigin && (
            <p className="mt-2 rounded border border-[#991b1b]/30 bg-[#fef2f2] p-2 text-[#991b1b]">
              Origin warning: third-party-forwarded files cannot be authenticated by hashing. Obtain the
              original from the source (bank/telecom/platform) before relying on it.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {missing.length === 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#0B1F3B]">
                <CheckCircle2 className="h-4 w-4 text-[#0B1F3B]" /> All particulars filled — ready for signature
              </span>
            ) : (
              <span className="font-semibold text-[#991b1b]">Incomplete ({missing.length}): {missing.join(" · ")}</span>
            )}
            <button type="button" onClick={downloadParticulars} disabled={!digest} className="inline-flex items-center gap-1 rounded border border-[#94a3b8] bg-[#F4F1EA] px-3 py-1.5 font-semibold text-[#0B1F3B] hover:bg-[#E5EEF6] disabled:opacity-40">
              <Download className="h-3.5 w-3.5" /> Download particulars JSON to sign with DSC
            </button>
          </div>
          <div className="mt-1 break-all font-mono text-[10px] text-[#455972]">Particulars SHA-256: {digest || "…"}</div>
        </div>

        {/* Printable Statutory Schedule Document */}
        <div className="border-2 border-[#0f172a] bg-[#F4F1EA] p-5 sm:p-7">
          <div className="border-b-2 border-[#0f172a] pb-3 text-center">
            <div className="text-[11px] font-bold tracking-wider text-[#223854] uppercase">
              THE SCHEDULE — [See Section 63(4)(c) of the Bharatiya Sakshya Adhiniyam, 2023]
            </div>
            <h1 className="mt-1 font-serif text-lg font-bold text-[#0B1F3B] sm:text-xl">
              ELECTRONIC RECORD CERTIFICATE WORKSHEET (PART A &amp; PART B)
            </h1>
            <div className="mt-1 font-mono text-xs text-[#223854]">
              Case / Intake Ref: <strong>{caseId}</strong> · Hash Intake Timestamp: {nowIst}
            </div>
          </div>

          {/* Scope & Authenticity Disclaimer printed directly on page */}
          <div className="mt-3 border border-[#94a3b8] bg-[#E5EEF6] px-3 py-2 text-[10.5px] leading-snug text-[#0B1F3B]">
            <strong>EVIDENTIARY SCOPE:</strong> (1) SHA-256 digests below prove{" "}
            <strong>post-acquisition byte integrity</strong> (that files have not changed since
            hashing); pre-acquisition origin authenticity must be established via bank/telecom
            corroboration and chain-of-custody seizure logs. (2) Formal court admissibility under
            BSA 2023 Sec. 63(4) requires physical/DSC execution of Part A and Part B below.
          </div>

          {/* PART A */}
          <section className="mt-4">
            <h2 className="bg-[#0f172a] px-2.5 py-1 text-xs font-bold tracking-wide text-[#e9edf2] uppercase">
              PART A — To Be Filled by the Party / Person in Charge of the Computer or Device
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#0B1F3B]">
              I,{" "}
              <strong className="underline">
                {custodianName.trim() || "___________________________"}
              </strong>{" "}
              ({custodianRole}), state that the electronic record(s) scheduled below were produced
              from the computer/communication device specified hereunder, satisfying the conditions
              of <strong>Section 63(2)(a)–(d)</strong> (regular use during the period, regular
              feeding of information in ordinary course of activities, and proper operating order):
            </p>

            <div className="mt-2 grid grid-cols-1 gap-1.5 border border-[#BFD3E6] bg-[#E5EEF6] p-2.5 text-[11px] sm:grid-cols-2">
              <div>
                <strong>Device Make / Model / OS:</strong>{" "}
                {deviceMakeModel.trim() || "___________________________"}
              </div>
              <div>
                <strong>Serial / IMEI / MAC ID:</strong>{" "}
                {deviceSerialImei.trim() || "___________________________"}
              </div>
              <div className="sm:col-span-2">
                <strong>Acquisition / Chain-of-Custody Origin:</strong>{" "}
                {acquisitionSource.trim() || "___________________________"}
              </div>
              {incidentSummary.trim() && (
                <div className="sm:col-span-2">
                  <strong>1930 Complaint Particulars:</strong> {incidentSummary}
                </div>
              )}
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse border border-[#94a3b8] text-left text-[10.5px]">
                <thead>
                  <tr className="bg-[#E5EEF6] text-[#0B1F3B]">
                    <th className="border border-[#94a3b8] px-2 py-1.5 font-bold">ID</th>
                    <th className="border border-[#94a3b8] px-2 py-1.5 font-bold">Artifact Name</th>
                    <th className="border border-[#94a3b8] px-2 py-1.5 font-bold">Record Class</th>
                    <th className="border border-[#94a3b8] px-2 py-1.5 font-bold">
                      Post-Intake Integrity Digest (SHA-256)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((ef) => (
                    <tr key={ef.file_id} className="odd:bg-[#F4F1EA] even:bg-[#E5EEF6]/50">
                      <td className="border border-[#BFD3E6] px-2 py-1 font-mono font-semibold">
                        {ef.file_id}
                      </td>
                      <td className="border border-[#BFD3E6] px-2 py-1 font-medium">
                        {ef.original_name}
                      </td>
                      <td className="border border-[#BFD3E6] px-2 py-1">
                        {humanizeFileType(ef.source_type)}
                      </td>
                      <td className="border border-[#BFD3E6] px-2 py-1 break-all font-mono text-[9.5px]">
                        {ef.sha256_hash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-4">
            <h2 className="bg-[#0B1F3B] px-2.5 py-1 text-xs font-bold tracking-wide text-[#e9edf2] uppercase">
              Acquisition &amp; Chain of Custody
            </h2>
            <div className="mt-2 border border-[#BFD3E6] bg-[#E5EEF6]/70 p-2.5 text-[11px]">
              <div><strong>Acquired:</strong> {acquiredAt ? acquiredAt.replace("T", " ") : "__________"} by {acquiredBy.trim() || "__________"}</div>
              <div><strong>Method:</strong> {acquisitionMethod || "__________"}</div>
              <div><strong>Source-side hash / tool:</strong> {sourceHashNote.trim() || "NONE RECORDED — origin rests on custody log and corroboration only"}</div>
              {custody.length > 0 && (
                <table className="mt-2 w-full border-collapse text-[10px]">
                  <tbody>
                    {custody.map((c, i) => (
                      <tr key={c.entry_hash}>
                        <td className="border border-[#BFD3E6] px-1.5 py-0.5">{i + 1}</td>
                        <td className="border border-[#BFD3E6] px-1.5 py-0.5">{c.at}</td>
                        <td className="border border-[#BFD3E6] px-1.5 py-0.5">{c.actor}</td>
                        <td className="border border-[#BFD3E6] px-1.5 py-0.5">{c.action} @ {c.location || "—"}</td>
                        <td className="border border-[#BFD3E6] px-1.5 py-0.5 break-all font-mono">{c.entry_hash.slice(0, 16)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="mt-1 break-all font-mono text-[9.5px] text-[#455972]">Particulars SHA-256 (sign this): {digest}</div>
            </div>
          </section>

          {/* PART B */}
          <section className="mt-4">
            <h2 className="bg-[#0f172a] px-2.5 py-1 text-xs font-bold tracking-wide text-[#e9edf2] uppercase">
              PART B — To Be Filled by the Expert &amp; Technical Triage Annex [Sec. 63(4)(c)]
            </h2>

            <p className="mt-2 text-[11.5px] leading-relaxed text-[#0B1F3B]">
              I,{" "}
              <strong className="underline">
                {expertName.trim() || "___________________________"}
              </strong>{" "}
              ({expertQualification.trim() || "Expert / Forensic Examiner Designation"}), certify
              that the cryptographic <strong>FIPS 180-4 SHA-256</strong> hash values scheduled in
              Part A were generated from the received electronic record copies and verified as
              follows:
            </p>

            <div className="mt-2.5 space-y-1.5 text-[11px]">
              {alertFindings.length === 0 ? (
                <p className="text-[#223854]">
                  No automated cross-source discrepancy or metadata alerts triggered.
                </p>
              ) : (
                alertFindings.map((f) => {
                  const h = humanizeFinding(f);
                  return (
                    <div key={f.finding_id} className="border border-[#BFD3E6] p-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#0B1F3B]">
                          [{f.finding_id}] {h.title}
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-[#223854]">
                          Triage: {f.confidence}
                          {f.review_decision
                            ? ` · Examiner: ${formatReviewAction(f.review_decision.action)}`
                            : " · Pending Examiner Sign-off"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] text-[#223854]">{f.summary}</p>
                      <div className="mt-0.5 font-mono text-[9.5px] text-[#455972]">
                        Source Pointer:{" "}
                        {f.evidence_pointers
                          .map((p) => `${p.original_name}@${p.locator} [SHA256:${p.sha256.slice(0, 12)}…]`)
                          .join(" | ")}
                      </div>
                    </div>
                  );
                })
              )}

              {controlFindings.length > 0 && (
                <div className="border border-[#BFD3E6] bg-[#E5EEF6] p-2 text-[10.5px] text-[#223854]">
                  <strong>Non-Escalated Controls / Inconclusive Checks ({controlFindings.length}):</strong>{" "}
                  {controlFindings.map((c) => `${c.finding_id} (${c.category})`).join(", ")}.
                </div>
              )}
            </div>

            {mode === "POLICE_IO" && (
              <div className="mt-2.5 rounded border border-[#94a3b8] bg-[#E5EEF6] p-2 text-[10.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-[#0B1F3B]">
                    <ShieldCheck className={`h-3.5 w-3.5 ${auditValid ? "text-[#0B1F3B]" : "text-[#991b1b]"}`} />
                    Examiner Decision Hash-Chain:{" "}
                    {auditValid ? "INTACT" : "BROKEN / TAMPER DETECTED"}
                  </span>
                  <span className="font-mono text-[#223854]">Logged Decisions: {reviews.length}</span>
                </div>
                <div className="mt-0.5 break-all font-mono text-[9.5px] text-[#455972]">
                  GENESIS_00000000 → {latestChainHash}
                </div>
              </div>
            )}
          </section>

          {/* Dual Statutory Signatures */}
          <div className="mt-5 grid grid-cols-2 gap-6 border-t border-[#94a3b8] pt-3 text-xs">
            <div>
              <div className="font-bold text-[#0B1F3B]">
                Part A Signature — Person in Charge of Device
              </div>
              <div className="mt-6 border-t border-dashed border-[#94a3b8] pt-1 text-[10.5px] text-[#455972]">
                {custodianName.trim() || "Name"}, Place &amp; Date
              </div>
            </div>
            <div>
              <div className="font-bold text-[#0B1F3B]">
                Part B Signature — Certifying Expert [Sec. 63(4)(c)]
              </div>
              <div className="mt-6 border-t border-dashed border-[#94a3b8] pt-1 text-[10.5px] text-[#455972]">
                {expertName.trim() || "Expert Name / Seal"}, Qualification &amp; Date
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
