"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileCheck2,
  FileSearch,
  Lock,
  PhoneCall,
  Plus,
  RotateCcw,
  ShieldAlert,
  Upload,
  Video,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  scanArtifactBatch,
  type BatchScanResult,
  type RawArtifactInput,
} from "@/lib/forensicScanner";
import { humanizeFileType } from "@/lib/humanize";
import { scanTextForFirewallAlerts, type FirewallAlert } from "@/lib/evidenceFirewall";
import { getOtherSideForFinding } from "@/lib/claimLedger";
import { VideoForensicInspector } from "@/components/VideoForensicInspector";
import { BsaCertificateModal } from "@/components/BsaCertificateModal";
import {
  isSpeechMediaFile,
  probeWhisperCapability,
  scanMediaWithWhisper,
  type WhisperScanReport,
} from "@/lib/whisperClient";
import {
  CitizenCategoryBars,
  CitizenEnfTrace,
  CitizenFileMatrix,
  citizenPlainCopy,
  CitizenSummaryRing,
  mapFindingToDomain,
  type CheckDomain,
} from "@/components/citizen/CitizenDataVisuals";

const ALLOWED_EXTS = [
  ".csv",
  ".txt",
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".wav",
  ".mp3",
  ".m4a",
  ".ogg",
  ".flac",
  ".mp4",
  ".mov",
  ".webm",
];

type ResultTab = "SUMMARY" | "DETAILS" | "MEDIA" | "HASHES";
type DetailFilter = "ALL" | "FLAGGED" | "INFO";

export default function CitizenVerifyPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchScanResult | null>(null);
  const [firewallAlerts, setFirewallAlerts] = useState<FirewallAlert[]>([]);
  const [certOpen, setCertOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTab>("SUMMARY");
  const [detailFilter, setDetailFilter] = useState<DetailFilter>("ALL");
  const [selectedDomain, setSelectedDomain] = useState<CheckDomain | null>(null);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showLimits, setShowLimits] = useState(false);
  const [whisperReady, setWhisperReady] = useState<boolean | null>(null);
  const [whisperApiBase, setWhisperApiBase] = useState("");
  const [includeWhisper, setIncludeWhisper] = useState(true);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const [whisperError, setWhisperError] = useState<string | null>(null);
  const [whisperReports, setWhisperReports] = useState<WhisperScanReport[]>([]);

  useEffect(() => {
    let active = true;
    probeWhisperCapability().then(({ asrAvailable, apiBase }) => {
      if (active) {
        setWhisperReady(asrAvailable);
        setWhisperApiBase(apiBase);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  const [networkAudit, setNetworkAudit] = useState<{
    requestsDuringScan: number;
    externalOriginsCount: number;
    scanMs: number;
  } | null>(null);
  const [packetId] = useState(
    () => `NCRP-1930-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
  );

  const countExternalOrigins = (): number => {
    if (typeof window === "undefined" || typeof performance === "undefined") return 0;
    const selfOrigin = window.location.origin;
    const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    return entries.filter((e) => {
      try {
        const u = new URL(e.name, selfOrigin);
        return u.origin !== selfOrigin && u.protocol !== "blob:" && u.protocol !== "data:";
      } catch {
        return false;
      }
    }).length;
  };

  const resetFilters = () => {
    setDetailFilter("ALL");
    setSelectedDomain(null);
    setSelectedFileId(null);
    setExpandedId(null);
  };

  const runLocalScan = async (inputs: RawArtifactInput[]) => {
    setScanning(true);
    setError(null);
    const beforeCount =
      typeof performance !== "undefined" ? performance.getEntriesByType("resource").length : 0;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const batch = await scanArtifactBatch(inputs);
      if (batch.files.length === 0) {
        setResult(null);
        setFirewallAlerts([]);
        setError(
          "Could not recognize file format. Check CSV headers (amount/utr/call) or WhatsApp .txt export format."
        );
        return;
      }
      const fwHits: FirewallAlert[] = [];
      const decoder = new TextDecoder("utf-8", { fatal: false });
      for (const item of inputs) {
        if (/\.(txt|csv|pdf)$/i.test(item.name)) {
          const snippet = decoder.decode(item.bytes.slice(0, 262_144));
          fwHits.push(...scanTextForFirewallAlerts(snippet, `${item.name}:raw_text`));
        }
      }
      setFirewallAlerts(fwHits);
      setResult(batch);
      resetFilters();
      setActiveTab("SUMMARY");
      const elapsed = Math.round(
        (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0
      );
      const afterCount =
        typeof performance !== "undefined" ? performance.getEntriesByType("resource").length : 0;
      setNetworkAudit({
        requestsDuringScan: Math.max(0, afterCount - beforeCount),
        externalOriginsCount: countExternalOrigins(),
        scanMs: elapsed,
      });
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
        `Unsupported file "${unsupported.name}". Please pick CSV, TXT, PDF, JPG, PNG, WAV, MP3, M4A, OGG, FLAC, or MP4/MOV/WebM.`
      );
      return;
    }
    setScanning(true);
    setError(null);
    setWhisperReports([]);
    setWhisperError(null);

    const speechFiles = list.filter((f) => isSpeechMediaFile(f.name));
    const inputs: RawArtifactInput[] = await Promise.all(
      list.map(async (f) => ({
        name: f.name,
        bytes: new Uint8Array(await f.arrayBuffer()),
        objectUrl: URL.createObjectURL(f),
      }))
    );

    // Resolve Whisper capability on-demand if user dropped a file before initial /api/health finished
    let canWhisper = whisperReady === true;
    let resolvedApiBase = whisperApiBase;
    if (includeWhisper && speechFiles.length > 0 && whisperReady === null) {
      const cap = await probeWhisperCapability();
      canWhisper = cap.asrAvailable;
      resolvedApiBase = cap.apiBase;
      setWhisperReady(cap.asrAvailable);
      setWhisperApiBase(cap.apiBase);
    }

    const willRunWhisper = canWhisper && includeWhisper && speechFiles.length > 0;

    // 1. Run Whisper speech scan FIRST (if audio/video present) so results never flash a premature verdict
    const reports: WhisperScanReport[] = [];
    if (willRunWhisper) {
      setWhisperBusy(true);
      try {
        for (const sf of speechFiles) {
          const rep = await scanMediaWithWhisper(sf, resolvedApiBase);
          reports.push(rep);
        }
        setWhisperReports(reports);
      } catch (err) {
        setWhisperError(
          err instanceof Error ? err.message : "Speech-to-text scan failed."
        );
      } finally {
        setWhisperBusy(false);
      }
    }

    // 2. Run local in-browser forensic scan
    await runLocalScan(inputs);

    // 3. Merge Whisper PIN/OTP/CVV disclosures & intent leads into the unified /verify result
    if (reports.length > 0) {
      setResult((prev) => {
        const base: BatchScanResult = prev ?? {
          files: speechFiles.map((sf, idx) => ({
            file_id: `F-AUDIO-${idx + 1}`,
            original_name: sf.name,
            vault_copy_path: URL.createObjectURL(sf),
            sha256_hash: "whisper-speech-intake",
            source_type: /\.(mp4|mov|webm)$/i.test(sf.name) ? "VIDEO_MP4" : "AUDIO_WAV",
          })),
          events: [],
          findings: [],
          enfTracesByFileId: {},
          videoReportsByFileId: {},
        };

        const addedFindings = [...base.findings];
        let nextIdx = addedFindings.length + 1;
        for (const rep of reports) {
          const matchedFile =
            base.files.find((bf) => bf.original_name === rep.file_name) ?? base.files[0];
          for (const d of rep.disclosures) {
            addedFindings.push({
              finding_id: `FND-ASR-${String(nextIdx++).padStart(3, "0")}`,
              category: "EVIDENCE_FIREWALL_ALERT",
              is_alert: true,
              confidence: "MEDIUM",
              uncertainty_reason:
                "DECISION_SUPPORT_ONLY — verify redacted timestamps against original recording.",
              summary: `Spoken ${d.label} disclosed in ${rep.file_name ?? "media"} (${d.digit_count} digits, masked): ${d.redacted_excerpt}`,
              evidence_pointers: [
                {
                  file_id: matchedFile?.file_id ?? "F-ASR",
                  original_name: rep.file_name ?? matchedFile?.original_name ?? "audio",
                  sha256: matchedFile?.sha256_hash ?? "whisper-scan",
                  locator: d.locator,
                  raw_excerpt: d.redacted_excerpt,
                },
              ],
              metadata: {
                disclosure_type: d.disclosure_type,
                digit_count: d.digit_count,
                model_size: rep.model_size,
              },
            });
          }
          for (const lead of rep.intent_leads) {
            addedFindings.push({
              finding_id: `FND-ASR-${String(nextIdx++).padStart(3, "0")}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "UNCERTAIN",
              uncertainty_reason:
                "DECISION_SUPPORT_ONLY — Hinglish/Hindi speech intent model flagged possible scam pressure.",
              summary: `Spoken scam cue: ${lead.predicted_class.replace(/_/g, " ")} (${Math.round(lead.probability * 100)}%) — ${lead.text}`,
              evidence_pointers: [
                {
                  file_id: matchedFile?.file_id ?? "F-ASR",
                  original_name: rep.file_name ?? matchedFile?.original_name ?? "audio",
                  sha256: matchedFile?.sha256_hash ?? "whisper-scan",
                  locator: lead.locator,
                  raw_excerpt: lead.text,
                },
              ],
              metadata: {
                predicted_class: lead.predicted_class,
                probability: lead.probability,
                model_size: rep.model_size,
              },
            });
          }
        }
        setError(null);
        return { ...base, findings: addedFindings };
      });
    }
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

  const downloadBundleJson = () => {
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

  const copyHash = async (id: string, hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const counts = useMemo(() => {
    const out = { flagged: 0, review: 0, info: 0 };
    if (!result) return out;
    for (const f of result.findings) {
      if (f.is_alert && f.confidence !== "UNCERTAIN") out.flagged += 1;
      else if (f.is_alert) out.review += 1;
      else out.info += 1;
    }
    return out;
  }, [result]);

  const videoFiles = useMemo(
    () => result?.files.filter((f) => f.source_type === "VIDEO_MP4") ?? [],
    [result]
  );
  const audioEnfEntries = useMemo(() => {
    if (!result) return [];
    return result.files
      .filter((f) => Boolean(result.enfTracesByFileId[f.file_id]))
      .map((f) => ({ file: f, analysis: result.enfTracesByFileId[f.file_id] }));
  }, [result]);
  const imageFiles = useMemo(
    () => result?.files.filter((f) => f.source_type === "IMAGE") ?? [],
    [result]
  );
  const hasMedia = videoFiles.length > 0 || audioEnfEntries.length > 0 || imageFiles.length > 0;

  const filteredDetails = useMemo(() => {
    if (!result) return [];
    return result.findings.filter((f) => {
      if (detailFilter === "FLAGGED" && !f.is_alert) return false;
      if (detailFilter === "INFO" && f.is_alert) return false;
      if (selectedDomain && mapFindingToDomain(f) !== selectedDomain) return false;
      if (selectedFileId && !f.evidence_pointers.some((p) => p.file_id === selectedFileId)) {
        return false;
      }
      return true;
    });
  }, [result, detailFilter, selectedDomain, selectedFileId]);

  const selectedFileName = selectedFileId
    ? result?.files.find((f) => f.file_id === selectedFileId)?.original_name ?? null
    : null;

  const totalAlerts = counts.flagged + counts.review;
  const verdictTone =
    counts.flagged > 0
      ? "border-l-red-700"
      : counts.review > 0
        ? "border-l-amber-600"
        : "border-l-emerald-700";
  const verdictTitle =
    counts.flagged > 0
      ? `${counts.flagged} suspicious ${counts.flagged === 1 ? "issue" : "issues"} found`
      : counts.review > 0
        ? `${counts.review} ${counts.review === 1 ? "item needs" : "items need"} a closer check`
        : "No tampering indicators found";
  const verdictSubtitle =
    totalAlerts > 0
      ? "Review the plain-English summary below and verify amounts directly in your bank app."
      : "No alerts triggered in the checks that could run on these files.";

  const tabs: Array<{ id: ResultTab; label: string; count?: number }> = [
    { id: "SUMMARY", label: "Summary" },
    { id: "DETAILS", label: "Details", count: result?.findings.length ?? 0 },
    ...(hasMedia
      ? [
          {
            id: "MEDIA" as const,
            label: "Media & Signals",
            count: videoFiles.length + audioEnfEntries.length + imageFiles.length,
          },
        ]
      : []),
    { id: "HASHES", label: "Hashes", count: result?.files.length ?? 0 },
  ];

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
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

      {/* Crisp Header — Same Color Scheme */}
      <header className="surface-chrome">
        <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Link href="/" className="inline-flex items-center gap-2 font-semibold text-ink">
              <BrandLogo className="h-5 w-5" tone="dark" />
              <span className="text-[15px] tracking-tight">SakshyaTrace</span>
            </Link>
            <span className="text-xs text-ink-muted">/ Citizen Check</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-900 sm:inline-flex">
              <Lock className="h-3 w-3 text-emerald-700" />
              Local Browser Only
            </span>
            <a
              href="tel:1930"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-900 hover:bg-red-100"
            >
              <PhoneCall className="h-3.5 w-3.5 text-red-700" />
              Helpline 1930
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1080px] px-4 py-5 sm:px-6 sm:py-6">
        {!result ? (
          /* STATE A: Calm Pre-Scan Hero */
          <>
            <Link
              href="/"
              className="mb-4 inline-flex min-h-[34px] items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to home
            </Link>

            <section className="overflow-hidden rounded-xl border border-line-strong bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-subtle/80 px-5 py-2.5 sm:px-7">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-900">
                  <Lock className="h-3.5 w-3.5 text-emerald-700" />
                  Local browser scan — CSP-enforced, zero file uploads
                </div>
                <span className="font-mono text-[11px] text-ink-muted">
                  Files stay inside your device RAM
                </span>
              </div>

              <div className="grid grid-cols-1 items-center gap-6 p-5 sm:p-7 lg:grid-cols-[1.15fr_0.85fr] lg:gap-8">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px] sm:leading-[1.2]">
                    Check suspicious receipts, chats, audio &amp; video locally
                  </h1>
                  <p className="mt-2.5 max-w-[58ch] text-sm leading-relaxed text-ink-secondary">
                    Verify payment screenshots, WhatsApp exports, bank CSVs, or call clips before
                    calling Helpline 1930 — without sending personal evidence to any cloud server.
                  </p>

                  <ol className="mt-4 grid grid-cols-1 gap-2 text-xs text-ink-secondary sm:grid-cols-3">
                    <li className="flex items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-[11px] font-semibold text-white">
                        1
                      </span>
                      <span>Drop files locally</span>
                    </li>
                    <li className="flex items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[11px] font-semibold text-accent">
                        2
                      </span>
                      <span>Read visual results</span>
                    </li>
                    <li className="flex items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[11px] font-semibold text-accent">
                        3
                      </span>
                      <span>Print 1930 Part-A</span>
                    </li>
                  </ol>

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
                    className={`mt-5 flex flex-col items-start gap-3 rounded-lg border border-dashed p-4 transition-colors sm:p-5 ${
                      dragging
                        ? "border-accent bg-accent-soft/70"
                        : "border-line-strong bg-subtle hover:border-slate-400"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Upload className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
                      <div className="text-sm font-medium text-ink">
                        Drag files here or select from this device
                      </div>
                    </div>
                    <p className="font-mono text-[11px] text-ink-muted">
                      CSV · TXT · PDF · JPG · PNG · WAV · MP3 · M4A · OGG · MP4 · MOV · WebM
                    </p>
                    {whisperReady !== false && (
                      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-[11.5px] text-teal-950">
                        <input
                          type="checkbox"
                          checked={includeWhisper}
                          onChange={(e) => setIncludeWhisper(e.target.checked)}
                          className="h-3.5 w-3.5 accent-teal-800"
                        />
                        <AudioLines className="h-3.5 w-3.5 shrink-0 text-teal-800" />
                        <span>
                          Auto-scan speech in audio &amp; video for spoken PIN / OTP / CVV (Whisper · deleted immediately)
                        </span>
                      </label>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => inputRef.current?.click()}
                        className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-md bg-accent px-5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        {whisperBusy
                          ? "Transcribing speech (Whisper)…"
                          : scanning
                            ? "Scanning files…"
                            : "Choose files"}
                      </button>
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={loadSampleUpiScam}
                        className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                      >
                        <FileSearch className="h-3.5 w-3.5 text-accent" />
                        Load sample scam bundle
                      </button>
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={loadSampleVideoPrivacyScan}
                        className="pressable inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                      >
                        <Video className="h-3.5 w-3.5 text-[#0E6B7E]" />
                        Load sample video
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5 text-[11.5px] text-ink-secondary">
                      <PhoneCall className="h-3.5 w-3.5 shrink-0 text-accent" />
                      <span>Have a scam call recording?</span>
                      <Link
                        href="/audio-scan"
                        className="font-semibold text-accent underline-offset-2 hover:underline"
                      >
                        Scan spoken PIN / OTP / CVV (opt-in Whisper) →
                      </Link>
                    </div>
                  </div>
                </div>

                <figure className="overflow-hidden rounded-lg border border-line bg-[#fafbfc]">
                  <img
                    src="/illustrations/citizen-shield-hero.jpg"
                    alt="Smartphone receipt under a forensic lens beside a sealed evidence folder and waveform"
                    className="aspect-[16/10] w-full object-cover"
                  />
                </figure>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mx-5 mb-5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900 sm:mx-7"
                >
                  {error}
                </div>
              )}
            </section>
          </>
        ) : (
          /* STATE B: Slim Top Bar + Structured Results Immediately Above the Fold */
          <div className="flex flex-col gap-4">
            {/* Slim Post-Scan Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line-strong bg-surface px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                <Lock className="h-3.5 w-3.5 text-emerald-700" />
                <span className="font-medium text-ink">
                  {result.files.length} {result.files.length === 1 ? "file" : "files"} scanned locally
                </span>
                {networkAudit && (
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    · {networkAudit.externalOriginsCount} external · {networkAudit.scanMs} ms
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New scan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setFirewallAlerts([]);
                    setWhisperReports([]);
                    setWhisperError(null);
                    setNetworkAudit(null);
                    resetFilters();
                  }}
                  aria-label="Clear results"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line bg-surface text-ink-muted hover:bg-subtle hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={downloadBundleJson}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => setCertOpen(true)}
                  className="pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  1930 Part-A
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
              >
                {error}
              </div>
            )}

            {(whisperBusy || whisperError || whisperReports.length > 0) && (
              <section className="rounded-lg border border-line-strong bg-surface p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-ink">
                    <AudioLines className="h-4 w-4 text-teal-800" />
                    Speech-to-Text PIN / OTP / CVV Scan (faster-whisper)
                  </span>
                  {whisperBusy && (
                    <span className="font-mono text-[11px] text-teal-800">
                      Transcribing audio/video track…
                    </span>
                  )}
                </div>

                {whisperError && (
                  <div className="mt-2.5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                    {whisperError}
                  </div>
                )}

                {whisperReports.map((rep, rIdx) => (
                  <div key={rIdx} className="mt-3 space-y-2 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                      <span>
                        {rep.file_name} · lang: {rep.detected_language ?? "?"} · {rep.duration_sec ?? 0}s
                      </span>
                      <span>model: faster-whisper {rep.model_size}</span>
                    </div>

                    {rep.disclosures.length === 0 && rep.intent_leads.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                        No spoken PIN / OTP / CVV disclosures or scam coercion cues detected in speech.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {rep.disclosures.map((d, dIdx) => (
                          <div
                            key={dIdx}
                            className="rounded-md border border-red-200 bg-red-50/80 px-3 py-2 text-red-950"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <ShieldAlert className="h-4 w-4 text-red-700" />
                                Spoken {d.label} disclosed ({d.digit_count} digits, masked)
                              </span>
                              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px]">
                                {d.locator}
                              </code>
                            </div>
                            <p className="mt-1 font-mono text-[11px]">{d.redacted_excerpt}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {rep.segments.length > 0 && (
                      <details className="rounded-md border border-line bg-subtle/60">
                        <summary className="cursor-pointer px-3 py-1.5 text-[11px] font-medium text-ink-secondary">
                          Redacted Speech Transcript ({rep.segments.length} segments)
                        </summary>
                        <div className="divide-y divide-line border-t border-line px-3 py-1 font-mono text-[10.5px] text-ink-secondary">
                          {rep.segments.map((s, sIdx) => (
                            <div key={sIdx} className="py-1.5">
                              <span className="mr-2 text-ink-muted tabular-nums">
                                [{s.start_sec.toFixed(1)}s–{s.end_sec.toFixed(1)}s]
                              </span>
                              {s.text}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ))}
              </section>
            )}

            {/* Clear Verdict Banner + 3-Number Strip */}
            <section
              className={`grid grid-cols-1 items-center gap-4 rounded-lg border border-line-strong border-l-4 bg-surface p-4 sm:p-5 md:grid-cols-[1fr_auto] ${verdictTone}`}
            >
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
                  {verdictTitle}
                </h1>
                <p className="mt-1 text-xs text-ink-secondary">{verdictSubtitle}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="rounded-md border border-line bg-subtle px-3 py-2 text-center">
                  <div className="font-mono text-lg font-semibold text-ink tabular-nums">
                    {result.files.length}
                  </div>
                  <div className="text-[10.5px] text-ink-muted">Files</div>
                </div>
                <div className="rounded-md border border-line bg-subtle px-3 py-2 text-center">
                  <div
                    className={`font-mono text-lg font-semibold tabular-nums ${
                      counts.flagged > 0 ? "text-red-700" : "text-emerald-700"
                    }`}
                  >
                    {counts.flagged}
                  </div>
                  <div className="text-[10.5px] text-ink-muted">Flagged</div>
                </div>
                <div className="rounded-md border border-line bg-subtle px-3 py-2 text-center">
                  <div className="font-mono text-lg font-semibold text-teal-800 tabular-nums">
                    {counts.review + counts.info}
                  </div>
                  <div className="text-[10.5px] text-ink-muted">Check / Info</div>
                </div>
              </div>
            </section>

            {/* Firewall Alert Banner (Only If Triggered) */}
            {firewallAlerts.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 border-l-4 border-l-red-800 bg-red-50/70 px-4 py-3 text-xs text-red-950"
              >
                <span className="font-semibold">
                  Safety alert: {firewallAlerts.length} concealed or spoofed{" "}
                  {firewallAlerts.length === 1 ? "pattern" : "patterns"} found inside file text.
                </span>
              </div>
            )}

            {/* 2-Column Structured Workspace */}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_300px]">
              {/* Left (Main): Tabbed Visual Results */}
              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center gap-1 border-b border-line">
                  {tabs.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`relative inline-flex min-h-[38px] items-center gap-1.5 px-3.5 text-xs font-medium transition-colors ${
                          active
                            ? "text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        <span>{tab.label}</span>
                        {typeof tab.count === "number" && (
                          <span className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-ink-secondary tabular-nums">
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Tab 1: Visual Summary */}
                {activeTab === "SUMMARY" && (
                  <div className="flex flex-col gap-4">
                    <CitizenSummaryRing
                      flaggedCount={counts.flagged}
                      reviewCount={counts.review}
                      infoCount={counts.info}
                    />
                    <CitizenCategoryBars
                      findings={result.findings}
                      activeDomain={selectedDomain}
                      onSelectDomain={(dom) => {
                        setSelectedDomain(dom);
                        if (dom) setActiveTab("DETAILS");
                      }}
                    />
                    <CitizenFileMatrix
                      files={result.files}
                      findings={result.findings}
                      selectedFileId={selectedFileId}
                      onSelectFile={(fid) => {
                        setSelectedFileId(fid);
                        if (fid) setActiveTab("DETAILS");
                      }}
                    />
                  </div>
                )}

                {/* Tab 2: Plain-English Expandable Details */}
                {activeTab === "DETAILS" && (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: "ALL", label: `All (${result.findings.length})` },
                            { id: "FLAGGED", label: `Flagged (${totalAlerts})` },
                            { id: "INFO", label: `Normal / Info (${counts.info})` },
                          ] as const
                        ).map((chip) => (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setDetailFilter(chip.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                              detailFilter === chip.id
                                ? "border-accent bg-accent-soft text-accent"
                                : "border-line bg-surface text-ink-secondary hover:bg-subtle"
                            }`}
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>

                      {(selectedDomain || selectedFileName) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {selectedDomain && (
                            <button
                              type="button"
                              onClick={() => setSelectedDomain(null)}
                              className="inline-flex items-center gap-1 rounded border border-line-strong bg-surface px-2 py-0.5 text-[11px] font-medium text-ink"
                            >
                              {selectedDomain}
                              <X className="h-3 w-3" />
                            </button>
                          )}
                          {selectedFileName && (
                            <button
                              type="button"
                              onClick={() => setSelectedFileId(null)}
                              className="inline-flex items-center gap-1 rounded border border-line-strong bg-surface px-2 py-0.5 text-[11px] font-medium text-ink"
                            >
                              {selectedFileName}
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {filteredDetails.length === 0 ? (
                      <div className="rounded-lg border border-line bg-surface px-4 py-8 text-center text-xs text-ink-muted">
                        No findings match this filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line-strong bg-surface">
                        {filteredDetails.map((f) => {
                          const plain = citizenPlainCopy(f);
                          const other = getOtherSideForFinding(f);
                          const isOpen = expandedId === f.finding_id;
                          const primaryPtr = f.evidence_pointers[0];
                          const badgeCls =
                            plain.tone === "alert"
                              ? "border-red-200 bg-red-50 text-red-900"
                              : plain.tone === "review"
                                ? "border-amber-200 bg-amber-50 text-amber-900"
                                : "border-teal-200 bg-teal-50 text-teal-900";
                          return (
                            <div key={f.finding_id}>
                              <button
                                type="button"
                                onClick={() => setExpandedId(isOpen ? null : f.finding_id)}
                                aria-expanded={isOpen}
                                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-subtle"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {f.is_alert ? (
                                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                                  ) : (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold leading-snug text-ink sm:text-[13px]">
                                      {plain.headline}
                                    </div>
                                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-ink-muted">
                                      {primaryPtr?.original_name}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <span
                                    className={`hidden rounded border px-2 py-0.5 text-[10.5px] font-medium sm:inline-flex ${badgeCls}`}
                                  >
                                    {plain.badge}
                                  </span>
                                  <ChevronDown
                                    className={`h-4 w-4 text-ink-muted transition-transform ${
                                      isOpen ? "rotate-180" : ""
                                    }`}
                                  />
                                </div>
                              </button>

                              {isOpen && (
                                <div className="space-y-3 border-t border-line bg-subtle/60 px-4 py-3.5 text-xs">
                                  <p className="leading-relaxed text-ink-secondary">
                                    {plain.explanation}
                                  </p>

                                  {f.is_alert && (
                                    <div className="rounded-md border border-line bg-surface px-3 py-2.5">
                                      <div className="text-[11px] font-semibold text-ink">
                                        Could be harmless if
                                      </div>
                                      <p className="mt-0.5 text-ink-secondary">
                                        {other.alternative_explanations[0]}
                                      </p>
                                    </div>
                                  )}

                                  {primaryPtr && (
                                    <div className="rounded-md border border-line bg-surface p-2.5">
                                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                        <span className="font-medium text-ink-muted">
                                          Technical proof
                                        </span>
                                        <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-ink-secondary">
                                          {primaryPtr.locator}
                                        </code>
                                      </div>
                                      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[10.5px] text-ink-secondary">
                                        {primaryPtr.raw_excerpt}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 3: Media & Signals */}
                {activeTab === "MEDIA" && hasMedia && (
                  <div className="flex flex-col gap-4">
                    {imageFiles.length > 0 && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {imageFiles.map((img) => (
                          <div
                            key={img.file_id}
                            className="overflow-hidden rounded-lg border border-line bg-surface"
                          >
                            <img
                              src={img.vault_copy_path}
                              alt={img.original_name}
                              className="h-48 w-full bg-subtle object-contain"
                            />
                            <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs">
                              <span className="truncate font-medium text-ink">
                                {img.original_name}
                              </span>
                              <span className="shrink-0 font-mono text-[10.5px] text-ink-muted">
                                {img.sha256_hash.slice(0, 8)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {audioEnfEntries.map(({ file, analysis }) => (
                      <CitizenEnfTrace
                        key={file.file_id}
                        fileName={file.original_name}
                        analysis={analysis}
                      />
                    ))}

                    {videoFiles.map((vf) => (
                      <VideoForensicInspector
                        key={vf.file_id}
                        videoUrl={vf.vault_copy_path}
                        fileName={vf.original_name}
                        mode="CITIZEN_PRIVACY"
                        containerReport={result.videoReportsByFileId[vf.file_id] ?? null}
                      />
                    ))}
                  </div>
                )}

                {/* Tab 4: Hashes */}
                {activeTab === "HASHES" && (
                  <div className="overflow-hidden rounded-lg border border-line-strong bg-surface">
                    <div className="flex items-center justify-between border-b border-line px-4 py-3">
                      <span className="text-xs font-semibold text-ink">
                        SHA-256 Fingerprints ({result.files.length})
                      </span>
                      <button
                        type="button"
                        onClick={downloadBundleJson}
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Save JSON
                      </button>
                    </div>
                    <div className="divide-y divide-line">
                      {result.files.map((ef) => (
                        <div
                          key={ef.file_id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-ink">{ef.original_name}</div>
                            <div className="text-[11px] text-ink-muted">
                              {humanizeFileType(ef.source_type)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="break-all font-mono text-[11px] text-accent">
                              {ef.sha256_hash}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyHash(ef.file_id, ef.sha256_hash)}
                              aria-label={`Copy SHA-256 for ${ef.original_name}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-line bg-surface text-ink-muted hover:bg-subtle hover:text-ink"
                            >
                              {copiedId === ef.file_id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right (Sticky 300px): Calm 3-Step Citizen Action Card */}
              <aside className="flex flex-col gap-3 rounded-lg border border-line-strong bg-surface p-4 lg:sticky lg:top-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Next Steps
                </h2>

                <ol className="space-y-3 text-xs">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-[10.5px] font-semibold text-white">
                      1
                    </span>
                    <div>
                      <div className="font-semibold text-ink">Keep the original file</div>
                      <p className="mt-0.5 leading-relaxed text-ink-secondary">
                        Avoid forwarding as a normal WhatsApp photo. Use Send as Document or email
                        to preserve original details.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[10.5px] font-semibold text-accent">
                      2
                    </span>
                    <div>
                      <div className="font-semibold text-ink">Match with your bank app</div>
                      <p className="mt-0.5 leading-relaxed text-ink-secondary">
                        Confirm the real UTR reference and settled amount in your official bank
                        statement before acting.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[10.5px] font-semibold text-accent">
                      3
                    </span>
                    <div>
                      <div className="font-semibold text-ink">Report quickly if scammed</div>
                      <p className="mt-0.5 leading-relaxed text-ink-secondary">
                        Call Helpline 1930 immediately and keep the Part-A worksheet ready for
                        official reporting.
                      </p>
                    </div>
                  </li>
                </ol>

                <div className="mt-1 flex flex-col gap-2 border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => setCertOpen(true)}
                    className="pressable inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    1930 &amp; BSA Part-A Worksheet
                  </button>
                  <a
                    href="tel:1930"
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-900 hover:bg-red-100"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-red-700" />
                    Call Helpline 1930
                  </a>
                </div>
              </aside>
            </div>

            {/* Collapsed Technical & Legal Limits Footer */}
            <div className="overflow-hidden rounded-lg border border-line bg-surface">
              <button
                type="button"
                aria-expanded={showLimits}
                onClick={() => setShowLimits((v) => !v)}
                className="flex min-h-[40px] w-full items-center justify-between px-4 py-2 text-left text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <span>Privacy guarantee &amp; forensic limits</span>
                <ChevronDown
                  className={`h-4 w-4 text-ink-muted transition-transform ${
                    showLimits ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showLimits && (
                <div className="space-y-2 border-t border-line px-4 py-3 text-xs leading-relaxed text-ink-secondary">
                  <p>
                    <strong className="text-ink">Zero-upload scan:</strong> Runs locally under{" "}
                    <code className="font-mono">connect-src &apos;self&apos;; form-action &apos;none&apos;</code>.
                  </p>
                  <p>
                    <strong className="text-ink">Scope of checks:</strong> Alerts are indicators for
                    verification — never standalone proof of tampering or innocence. SHA-256 locks
                    post-intake integrity only.
                  </p>
                  <p>
                    <strong className="text-ink">BSA Sec. 63(4) draft:</strong> The downloaded
                    Part-A worksheet is unsigned and must be completed and signed before court use.
                  </p>
                </div>
              )}
            </div>
          </div>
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
