"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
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
  const [showHashes, setShowHashes] = useState(false);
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
        `Unsupported file "${unsupported.name}". Please pick a PDF, WhatsApp .txt, Bank .csv, JPG/PNG, WAV audio, or MP4/MOV video.`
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
    <div className="min-h-[100dvh] bg-[#F6F7F9] text-slate-900">
      {/* Simple Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="inline-flex items-center gap-2 font-bold text-slate-950">
              <ShieldCheck className="h-5 w-5 text-[#1F497D]" />
              <span>SakshyaTrace</span>
            </Link>
            <span className="text-xs font-medium text-slate-500">/ Citizen Scam &amp; Video Check</span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="tel:1930"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
            >
              <PhoneCall className="h-3.5 w-3.5 text-red-700" />
              Helpline 1930
            </a>
            <Link
              href="/workbench"
              className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Police Workbench
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1040px] px-4 py-6 sm:px-6">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to home
        </Link>

        {/* Step 1: Upload Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
            <Lock className="h-3.5 w-3.5 text-emerald-700" />
            100% Private — Files stay on your device (nothing is uploaded)
          </div>

          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
            Check if a file is fake or leaks your location
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Drop your payment receipt (PDF/photo), WhatsApp chat (.txt), bank statement (.csv), call
            audio (.wav), or video (.mp4).
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) await handleFilesSelected(e.dataTransfer.files);
            }}
            className={`mt-5 flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragging
                ? "border-[#1F497D] bg-blue-50/70"
                : "border-slate-300 bg-slate-50/60 hover:border-slate-400"
            }`}
          >
            <Upload className="h-6 w-6 text-[#1F497D]" />
            <div className="text-sm font-bold text-slate-900">
              Drag &amp; drop files here, or pick from your device
            </div>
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
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={scanning}
                onClick={() => inputRef.current?.click()}
                className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#16375F] disabled:opacity-50"
              >
                {scanning ? "Checking files…" : "Choose files"}
              </button>
              <button
                type="button"
                disabled={scanning}
                onClick={loadSampleUpiScam}
                className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#1F497D]" />
                Try sample scam
              </button>
              <button
                type="button"
                disabled={scanning}
                onClick={loadSampleVideoPrivacyScan}
                className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Video className="h-3.5 w-3.5 text-teal-700" />
                Try sample video
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900"
            >
              {error}
            </div>
          )}
        </section>

        {/* Step 2: Plain-Language Results */}
        {result && (
          <section className="mt-6 flex flex-col gap-5">
            {/* Verdict + One-Click Export */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <h2 className="text-lg font-bold text-slate-950">
                  {alerts.length > 0
                    ? `${alerts.length} suspicious ${alerts.length === 1 ? "problem" : "problems"} found`
                    : "No tampering found"}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Checked {result.files.length} {result.files.length === 1 ? "file" : "files"} locally
                  in your browser. Print the certificate below before reporting to 1930 or Police.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCertOpen(true)}
                  className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16375F]"
                >
                  <FileCheck2 className="h-4 w-4" />
                  Print 1930 &amp; BSA Certificate (PDF)
                </button>
                <button
                  type="button"
                  onClick={downloadPoliceBundleJson}
                  className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" />
                  Save JSON
                </button>
              </div>
            </div>

            {/* Video Inspector if Video Present */}
            {videoFiles.map((vf) => (
              <VideoForensicInspector
                key={vf.file_id}
                videoUrl={vf.vault_copy_path}
                fileName={vf.original_name}
                mode="CITIZEN_PRIVACY"
                containerReport={result.videoReportsByFileId[vf.file_id] ?? null}
              />
            ))}

            {/* Problem Cards */}
            {alerts.length > 0 && (
              <div className="flex flex-col gap-3">
                {alerts.map((f) => {
                  const h = humanizeFinding(f);
                  return (
                    <div
                      key={f.finding_id}
                      className="rounded-xl border border-red-200 bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-950">
                          <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                          {h.title}
                        </span>
                        <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-900">
                          {h.badgeLabel}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{h.subtitle}</p>
                      <div className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        <strong className="text-slate-800">Proof in file:</strong>{" "}
                        {f.evidence_pointers[0]?.original_name} ({f.evidence_pointers[0]?.locator})
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Safe / Inconclusive */}
            {controls.map((f) => {
              const h = humanizeFinding(f);
              return (
                <div
                  key={f.finding_id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    {h.title}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{h.subtitle}</p>
                </div>
              );
            })}

            {/* Collapsible Technical SHA-256 Fingerprints (reduces visual noise) */}
            <div className="rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setShowHashes((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span>View locked SHA-256 file fingerprints ({result.files.length} files)</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showHashes ? "rotate-180" : ""}`}
                />
              </button>
              {showHashes && (
                <div className="divide-y divide-slate-200 border-t border-slate-200 px-4 py-2">
                  {result.files.map((ef) => (
                    <div
                      key={ef.file_id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-900">
                        {ef.original_name}{" "}
                        <span className="text-slate-500">({humanizeFileType(ef.source_type)})</span>
                      </span>
                      <code className="break-all font-mono text-[11px] text-[#1F497D]">
                        {ef.sha256_hash}
                      </code>
                    </div>
                  ))}
                </div>
              )}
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
