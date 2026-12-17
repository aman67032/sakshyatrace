"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Upload,
  Video,
} from "lucide-react";
import {
  scanArtifactBatch,
  type BatchScanResult,
  type RawArtifactInput,
} from "@/lib/forensicScanner";
import { humanizeFileType, humanizeFinding } from "@/lib/humanize";
import { VideoForensicInspector } from "@/components/VideoForensicInspector";
import { BsaCertificateModal } from "@/components/BsaCertificateModal";

const ALLOWED_EXTS = [
  ".csv",
  ".txt",
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".wav",
  ".mp4",
  ".mov",
  ".webm",
];

export default function CitizenVerifyPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchScanResult | null>(null);
  const [certOpen, setCertOpen] = useState(false);
  const [packetId] = useState(
    () => `NCRP-1930-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
  );

  const runLocalScan = async (inputs: RawArtifactInput[]) => {
    setScanning(true);
    setError(null);
    try {
      const batch = await scanArtifactBatch(inputs);
      setResult(batch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan files locally.");
    } finally {
      setScanning(false);
    }
  };

  const handleFilesSelected = async (selected: FileList | File[]) => {
    const list = Array.from(selected);
    if (list.length === 0) return;
    const unsupported = list.find(
      (f) => !ALLOWED_EXTS.some((ext) => f.name.toLowerCase().endsWith(ext))
    );
    if (unsupported) {
      setError(
        `Unsupported file "${unsupported.name}". Choose PDF, WhatsApp TXT, Bank CSV, JPG/PNG, WAV, or MP4/MOV/WebM.`
      );
      return;
    }
    const inputs: RawArtifactInput[] = await Promise.all(
      list.map(async (f) => ({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
        objectUrl: URL.createObjectURL(f),
      }))
    );
    await runLocalScan(inputs);
  };

  const loadSampleUpiScam = async () => {
    setScanning(true);
    setError(null);
    try {
      const sampleNames = [
        "receipt_forged_45k.pdf",
        "bank_statement.csv",
        "whatsapp_chat.txt",
        "real_whu_spliced_call.wav",
      ];
      const inputs: RawArtifactInput[] = await Promise.all(
        sampleNames.map(async (name) => {
          const res = await fetch(`/case_data/${name}`);
          if (!res.ok) throw new Error(`Missing sample asset ${name}`);
          const buf = await res.arrayBuffer();
          return {
            name,
            bytes: new Uint8Array(buf),
            objectUrl: `/case_data/${name}`,
          };
        })
      );
      await runLocalScan(inputs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load sample scam bundle.");
      setScanning(false);
    }
  };

  const loadSampleVideoPrivacyScan = async () => {
    setScanning(true);
    setError(null);
    try {
      const res = await fetch("/sakshyatrace-demo.mp4");
      if (!res.ok) throw new Error("Sample video unavailable.");
      const buf = await res.arrayBuffer();
      await runLocalScan([
        {
          name: "citizen_witness_clip.mp4",
          bytes: new Uint8Array(buf),
          objectUrl: "/sakshyatrace-demo.mp4",
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load sample video.");
      setScanning(false);
    }
  };

  const downloadPoliceBundleJson = () => {
    if (!result) return;
    const bundle = {
      packet_type: "SakshyaTrace Citizen 1930 & BSA Sec. 63(4) Part-A Hash Bundle",
      packet_id: packetId,
      generated_at_utc: new Date().toISOString(),
      zero_pii_local_mode: true,
      files: result.files.map((f) => ({
        file_id: f.file_id,
        original_name: f.original_name,
        source_type: f.source_type,
        sha256_hash: f.sha256_hash,
      })),
      pre_triage_findings: result.findings,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${packetId}_citizen_evidence_hashes.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const alerts = result?.findings.filter((f) => f.is_alert) ?? [];
  const controls = result?.findings.filter((f) => !f.is_alert) ?? [];
  const videoFiles = result?.files.filter((f) => f.source_type === "VIDEO_MP4") ?? [];

  return (
    <div className="min-h-[100dvh] bg-[#F2F4F7] text-slate-900">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-bold tracking-tight text-slate-900"
            >
              <ShieldCheck className="h-5 w-5 text-[#1F497D]" />
              <span>SakshyaTrace</span>
            </Link>
            <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-900">
              CITIZEN 1930 &amp; WITNESS PRIVACY SHIELD
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="tel:1930"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
            >
              <PhoneCall className="h-3.5 w-3.5 text-red-700" />
              Cyber Fraud Helpline: 1930
            </a>
            <Link
              href="/workbench"
              className="pressable inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[#1F497D] px-3 py-1 text-xs font-semibold text-white hover:bg-[#16375F]"
            >
              Police / FSL Workbench
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6">
        <div className="mb-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to overview
          </Link>
        </div>

        {/* Hero / Privacy Guarantee Box */}
        <section className="rounded-xl border border-slate-300 bg-[#FAFAF8] p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-emerald-800">
              <Lock className="h-3.5 w-3.5" />
              100% BROWSER-LOCAL · 0 BYTES UPLOADED · WEB CRYPTO SHA-256
            </span>
            <span className="font-mono text-xs text-slate-500">
              BSA 2023 Sec. 63(4) Part-A Ready
            </span>
          </div>

          <h1 className="mt-3.5 text-xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Check suspicious receipts, chats, calls &amp; video leaks before you pay or report.
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-700">
            Drop a scammer&apos;s UPI PDF receipt, WhatsApp chat export, bank CSV, call recording,
            or video clip. Everything runs inside your browser memory: check for Canva edits, UTR
            amount mismatches, 50 Hz audio cuts, or embedded GPS/location leaks — then print an
            official <strong>1930 / cybercrime.gov.in SHA-256 Evidence Certificate</strong>.
          </p>

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) {
                await handleFilesSelected(e.dataTransfer.files);
              }
            }}
            className={`mt-5 flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragging
                ? "border-[#1F497D] bg-blue-50/70"
                : "border-slate-300 bg-white hover:border-slate-400"
            }`}
          >
            <Upload className="h-6 w-6 text-[#1F497D]" />
            <div className="text-sm font-bold text-slate-900">
              Drop suspicious PDF, WhatsApp .txt, Bank .csv, .wav call, or .mp4/.mov video
            </div>
            <p className="max-w-lg text-xs text-slate-600">
              Tip: Drop a suspicious receipt/chat <em>together</em> with your bank statement CSV to
              automatically cross-verify UTR transaction amounts.
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".csv,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp4,.mov,.webm"
              onChange={async (e) => {
                if (e.target.files?.length) await handleFilesSelected(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={scanning}
                onClick={() => inputRef.current?.click()}
                className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16375F] disabled:opacity-50"
              >
                {scanning ? "Scanning locally…" : "Select file(s) from device"}
              </button>
              <button
                type="button"
                disabled={scanning}
                onClick={loadSampleUpiScam}
                className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#1F497D]" />
                Try sample UPI scam bundle
              </button>
              <button
                type="button"
                disabled={scanning}
                onClick={loadSampleVideoPrivacyScan}
                className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Video className="h-3.5 w-3.5 text-teal-700" />
                Try 0.5x Video 50 Hz Privacy Scan
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900"
            >
              {error}
            </div>
          )}
        </section>

        {/* Results Surface */}
        {result && (
          <section className="mt-6 flex flex-col gap-5">
            {/* Citizen Export & 1930 Action Banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-300 bg-white p-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-slate-950">
                    Local Verification Result ({result.files.length}{" "}
                    {result.files.length === 1 ? "file" : "files"} hashed)
                  </h2>
                  <span
                    className={`rounded-md px-2.5 py-0.5 text-xs font-bold ${
                      alerts.length > 0
                        ? "bg-red-50 text-red-900 ring-1 ring-red-200"
                        : "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200"
                    }`}
                  >
                    {alerts.length > 0
                      ? `${alerts.length} red flag(s) detected`
                      : "0 tamper alerts triggered"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Lock your SHA-256 hashes below before forwarding files on WhatsApp (forwarding
                  alters original file hashes).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCertOpen(true)}
                  className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16375F]"
                >
                  <FileCheck2 className="h-4 w-4" />
                  1930 &amp; BSA Part-A Certificate (PDF)
                </button>
                <button
                  type="button"
                  onClick={downloadPoliceBundleJson}
                  className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" />
                  Save Police IO Hash Bundle (.json)
                </button>
              </div>
            </div>

            {/* Live Video 0.5x 50Hz & Privacy Redaction HUD if video present */}
            {videoFiles.map((vf) => (
              <VideoForensicInspector
                key={vf.file_id}
                videoUrl={vf.vault_copy_path}
                fileName={vf.original_name}
                mode="CITIZEN_PRIVACY"
                containerReport={result.videoReportsByFileId[vf.file_id] ?? null}
              />
            ))}

            {/* Red Flag Findings */}
            {alerts.length > 0 && (
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-bold text-red-900">
                  Suspicious Discrepancies &amp; Risks Found ({alerts.length})
                </h3>
                {alerts.map((f) => {
                  const h = humanizeFinding(f);
                  return (
                    <div
                      key={f.finding_id}
                      className="rounded-xl border border-red-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-950">
                          <AlertTriangle className="h-4 w-4 text-red-700" />
                          {h.title}
                        </span>
                        <span className="rounded bg-red-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-900">
                          {h.badgeLabel} · {f.confidence}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-700">{f.summary}</p>
                      {f.uncertainty_reason && (
                        <p className="mt-1 text-xs font-medium text-amber-900">
                          Guardrail note: {f.uncertainty_reason}
                        </p>
                      )}
                      <div className="mt-2.5 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700">
                        {f.evidence_pointers.map((p, idx) => (
                          <div key={`${p.file_id}-${idx}`} className="break-all">
                            <strong>
                              {p.original_name} ({p.locator}):
                            </strong>{" "}
                            {p.raw_excerpt}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Safe / Inconclusive Items */}
            {controls.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <h3 className="text-sm font-bold text-slate-800">
                  Verified Neutral / Inconclusive Checks ({controls.length})
                </h3>
                {controls.map((f) => {
                  const h = humanizeFinding(f);
                  return (
                    <div
                      key={f.finding_id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          {h.title}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700">
                          {f.confidence}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{f.summary}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Cryptographic File Hash Table */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                Locked Original File Fingerprints (SHA-256)
              </h3>
              <div className="mt-2.5 divide-y divide-slate-200">
                {result.files.map((ef) => (
                  <div
                    key={ef.file_id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{ef.original_name}</span>{" "}
                      <span className="text-slate-500">({humanizeFileType(ef.source_type)})</span>
                    </div>
                    <code className="break-all font-mono text-[11px] text-[#1F497D]">
                      {ef.sha256_hash}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      {result && (
        <BsaCertificateModal
          open={certOpen}
          onClose={() => setCertOpen(false)}
          mode="CITIZEN_1930"
          caseId={packetId}
          files={result.files}
          findings={result.findings}
        />
      )}
    </div>
  );
}
