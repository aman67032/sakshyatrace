"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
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
  X,
} from "lucide-react";
import {
  scanArtifactBatch,
  sha256Bytes,
  type BatchScanResult,
  type RawArtifactInput,
} from "@/lib/forensicScanner";
import { humanizeFileType } from "@/lib/humanize";
import { scanTextForFirewallAlerts, type FirewallAlert } from "@/lib/evidenceFirewall";
import { getOtherSideForFinding } from "@/lib/claimLedger";
import { VideoForensicInspector } from "@/components/VideoForensicInspector";
import { BsaCertificateModal } from "@/components/BsaCertificateModal";
import { PageStageShowDemo } from "@/components/PageStageShowDemo";
import { PlainEnglishSummary } from "@/components/PlainEnglishSummary";
import {
  isSpeechMediaFile,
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
  ".tsv",
  ".xlsx",
  ".xls",
  ".ods",
  ".txt",
  ".pdf",
  ".docx",
  ".eml",
  ".json",
  ".jsonl",
  ".xml",
  ".zip",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".bmp",
  ".svg",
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
  const [scanProgress, setScanProgress] = useState<string | null>(null);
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
  const [includeWhisper, setIncludeWhisper] = useState(false);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const [whisperError, setWhisperError] = useState<string | null>(null);
  const [whisperReports, setWhisperReports] = useState<WhisperScanReport[]>([]);
  const objectUrlsRef = useRef<string[]>([]);

  const revokeObjectUrls = () => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  };

  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      objectUrlsRef.current = [];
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
    setScanProgress("Preparing local scan...");
    setError(null);
    const beforeCount =
      typeof performance !== "undefined" ? performance.getEntriesByType("resource").length : 0;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const batch = await scanArtifactBatch(inputs, undefined, {
        onProgress: (msg) => setScanProgress(msg),
      });
      if (batch.files.length === 0) {
        setResult(null);
        setFirewallAlerts([]);
        setError(
          "Could not recognize file format. Check CSV/TSV/Excel headers (amount/utr/call/ipdr/sdr/ncrp), WhatsApp .txt, .eml, .json/.xml, or .zip export."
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
      setScanProgress(null);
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
        `Unsupported file "${unsupported.name}". Please pick CSV, TSV, XLSX, XLS, ODS, TXT, PDF, DOCX, EML, JSON, XML, ZIP, JPG, PNG, WebP, BMP, SVG, WAV, MP3/M4A/OGG/FLAC, or MP4/MOV/WebM.`
      );
      return;
    }
    const hasCompressedAudioOnly = list.some((f) => /\.(mp3|m4a|ogg|flac)$/i.test(f.name));
    if (hasCompressedAudioOnly && !includeWhisper) {
      setError(
        "MP3/M4A/OGG/FLAC requires opt-in Whisper speech scan. Tick the Whisper checkbox below or use .wav/.mp4 for 100% on-device checks."
      );
      return;
    }

    revokeObjectUrls();
    setScanning(true);
    setError(null);
    setResult(null);
    setFirewallAlerts([]);
    setWhisperReports([]);
    setWhisperError(null);
    setNetworkAudit(null);
    resetFilters();

    const speechFiles = list.filter((f) => isSpeechMediaFile(f.name));
    const inputs: RawArtifactInput[] = await Promise.all(
      list.map(async (f) => {
        const objectUrl = URL.createObjectURL(f);
        objectUrlsRef.current.push(objectUrl);
        return {
          name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
          objectUrl,
        };
      })
    );

    const reports: WhisperScanReport[] = [];
    if (includeWhisper && speechFiles.length > 0) {
      setWhisperBusy(true);
      try {
        for (const sf of speechFiles) {
          const rep = await scanMediaWithWhisper(sf, "");
          reports.push(rep);
        }
        setWhisperReports(reports);
      } catch (err) {
        setWhisperError(err instanceof Error ? err.message : "Speech-to-text scan failed.");
      } finally {
        setWhisperBusy(false);
      }
    }

    await runLocalScan(inputs);

    if (reports.length > 0) {
      const speechHashes = await Promise.all(
        inputs
          .filter((inp) => isSpeechMediaFile(inp.name))
          .map(async (inp) => ({
            name: inp.name,
            sha256: await sha256Bytes(inp.bytes),
            objectUrl: inp.objectUrl ?? "",
          }))
      );
      setResult((prev) => {
        const fallbackFiles = speechHashes.map((sh, idx) => ({
          file_id: `UPL-${sh.sha256.slice(0, 8).toUpperCase() || idx + 1}`,
          original_name: sh.name,
          vault_copy_path: sh.objectUrl,
          sha256_hash: sh.sha256,
          source_type: (/\.(mp4|mov|webm)$/i.test(sh.name) ? "VIDEO_MP4" : "AUDIO_WAV") as
            | "VIDEO_MP4"
            | "AUDIO_WAV",
        }));
        const base: BatchScanResult = prev ?? {
          files: fallbackFiles,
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
          const matchedHash =
            matchedFile?.sha256_hash ??
            speechHashes.find((sh) => sh.name === rep.file_name)?.sha256 ??
            "";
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
                  sha256: matchedHash,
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
                  sha256: matchedHash,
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
  const verdictBannerCls =
    counts.flagged > 0
      ? "border-[#991b1b]/35 border-l-4 border-l-[#991b1b] bg-[#fef2f2]"
      : counts.review > 0
        ? "border-[#0B1F3B]/35 border-l-4 border-l-[#0B1F3B] bg-[#BFD3E6]"
        : "border-[#BFD3E6] border-l-4 border-l-[#0B1F3B] bg-[#E5EEF6]";
  const verdictHeadingCls =
    counts.flagged > 0
      ? "text-[#991b1b]"
      : counts.review > 0
        ? "text-[#0B1F3B]"
        : "text-[#0B1F3B]";
  const verdictTitle =
    counts.flagged > 0
      ? "Signs of editing"
      : counts.review > 0
        ? "Cannot tell"
        : "None found";
  const verdictSubtitle =
    counts.flagged > 0
      ? "What do I do next? Do not send money or share OTPs. Call 1930 or report at cybercrime.gov.in with your downloaded report."
      : counts.review > 0
        ? "What do I do next? Verify amounts and sender details directly in your bank app before taking action."
        : "What do I do next? No tampering signs appeared in the checks that ran. Still double-check with the sender if anything feels off.";

  const tabs: Array<{ id: ResultTab; label: string; count?: number }> = [
    { id: "SUMMARY", label: "Summary" },
    { id: "DETAILS", label: "Details", count: result?.findings.length ?? 0 },
    ...(hasMedia
      ? [
          {
            id: "MEDIA" as const,
            label: "Photo, audio, video",
            count: videoFiles.length + audioEnfEntries.length + imageFiles.length,
          },
        ]
      : []),
    { id: "HASHES", label: "File fingerprint", count: result?.files.length ?? 0 },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#ECE8DF] text-[#0B1F3B]">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".csv,.xlsx,.xls,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp3,.m4a,.ogg,.flac,.mp4,.mov,.webm"
        onChange={async (e) => {
          if (e.target.files?.length) await handleFilesSelected(e.target.files);
          e.target.value = "";
        }}
        className="hidden"
      />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        {!result ? (
          /* STATE A: Citizen Check Pre-Scan */
          <>
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
            {/* Left Column */}
            <div className="flex flex-col gap-6">
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-[#0B1F3B] sm:text-4xl sm:leading-[1.15]">
                  Check files on this device
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#223854] sm:text-base">
                  Inspect payment receipts, chat exports, audio, and video in your browser. Files
                  stay on this device.
                </p>
              </div>

              {/* 3-Step Flow (flat, no card box) */}
              <div className="grid grid-cols-1 gap-4 py-1 sm:grid-cols-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#0B1F3B] font-mono text-xs font-semibold text-[#F4F1EA]">
                    1
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#0B1F3B]">Add file</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                      Drop a file or load the sample scam bundle.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#0B1F3B] font-mono text-xs font-semibold text-[#F4F1EA]">
                    2
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#0B1F3B]">Read verdict</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                      Review flagged edits, mismatches, and metadata notes.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#0B1F3B] font-mono text-xs font-semibold text-[#F4F1EA]">
                    3
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#0B1F3B]">Save report</h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                      Download SHA-256 hashes or a 1930 Part-A draft.
                    </p>
                  </div>
                </div>
              </div>

              {/* Supported File Types (flat, no card box) */}
              <div className="border-t border-[#BFD3E6] pt-5">
                <h2 className="mb-3 text-sm font-semibold text-[#0B1F3B]">
                  Supported file types
                </h2>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#0B1F3B]" />
                    <div>
                      <div className="text-sm font-semibold text-[#0B1F3B]">PDF / Receipts</div>
                      <div className="text-xs text-[#455972]">
                        Payment receipts, bank statements, PDFs
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#0B1F3B]" />
                    <div>
                      <div className="text-sm font-semibold text-[#0B1F3B]">Chats / CSV</div>
                      <div className="text-xs text-[#455972]">
                        WhatsApp .txt exports, transaction logs
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#0B1F3B]" />
                    <div>
                      <div className="text-sm font-semibold text-[#0B1F3B]">
                        Audio (WAV)
                      </div>
                      <div className="text-xs text-[#455972]">
                        Uncompressed WAV call recordings (50/60 Hz ENF on-device)
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#0B1F3B]" />
                    <div>
                      <div className="text-sm font-semibold text-[#0B1F3B]">Photos / Video</div>
                      <div className="text-xs text-[#455972]">JPG, PNG, MP4, MOV, WebM</div>
                    </div>
                  </div>
                </div>
                <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3 py-2.5 text-[11.5px] text-[#0B1F3B]">
                  <input
                    type="checkbox"
                    checked={includeWhisper}
                    onChange={(e) => setIncludeWhisper(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#0B1F3B]"
                  />
                  <AudioLines className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3B]" />
                  <span>
                    <strong className="font-semibold">
                      Include spoken PIN / OTP / CVV speech scan (opt-in Whisper)
                    </strong>{" "}
                    — unchecked by default. When ticked, audio/video is sent to same-origin{" "}
                    <code className="font-mono text-[10.5px]">/api/audio/scan</code> for transcription
                    alongside full local verification and deleted immediately.
                  </span>
                </label>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#223854]">
                  <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" />
                  <span>Have a scam call recording?</span>
                  <Link
                    href="/audio-scan"
                    className="font-semibold text-[#0B1F3B] underline underline-offset-2 hover:text-[#991b1b]"
                  >
                    Scan spoken PIN / OTP / CVV (opt-in Whisper) →
                  </Link>
                </div>
              </div>

              {/* Primary CTAs */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#0B1F3B] px-6 text-sm font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B] disabled:opacity-50"
                >
                  {scanning ? "Scanning on device…" : "Choose file"}
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={loadSampleUpiScam}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-5 text-sm font-semibold text-[#0B1F3B] transition-colors hover:bg-[#E5EEF6] disabled:opacity-50"
                >
                  Try sample scam
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={loadSampleVideoPrivacyScan}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md px-3 text-xs font-medium text-[#223854] underline-offset-4 hover:text-[#0B1F3B] hover:underline disabled:opacity-50"
                >
                  Try sample video
                </button>
              </div>

              {scanning && scanProgress && (
                <div
                  role="status"
                  className="rounded-md border border-[#0B1F3B]/20 bg-[#F4F1EA] px-3.5 py-2 text-xs font-medium text-[#0B1F3B]"
                >
                  {scanProgress}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]"
                >
                  {error}
                </div>
              )}
            </div>

            {/* Right Column: Polaroid-Style Drop Zone */}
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
              className={`mx-auto flex w-full max-w-[420px] flex-col rounded-[3px] border bg-[#F4F1EA] px-4 pt-4 pb-8 shadow-[0_18px_36px_rgba(15,23,42,0.14),0_2px_6px_rgba(15,23,42,0.08)] transition-all duration-300 sm:px-5 sm:pt-5 sm:pb-10 ${
                dragging
                  ? "rotate-0 border-[#0B1F3B] bg-[#f8fbff]"
                  : "-rotate-[1.2deg] border-[#BFD3E6] hover:rotate-0"
              }`}
            >
              <button
                type="button"
                disabled={scanning}
                onClick={() => inputRef.current?.click()}
                className={`flex aspect-square w-full flex-col items-center justify-center rounded-[2px] border border-dashed px-6 py-8 text-center transition-colors disabled:opacity-60 ${
                  dragging
                    ? "border-[#0B1F3B] bg-[#BFD3E6]"
                    : "border-[#94a3b8] bg-[#E5EEF6]/75 hover:border-[#0B1F3B] hover:bg-[#E5EEF6]"
                }`}
              >
                <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#F4F1EA] text-[#0B1F3B]">
                  <Upload className="h-5 w-5" />
                </span>
                <span className="text-base font-semibold text-[#0B1F3B]">
                  {dragging ? "Release to scan files" : "Drop files here"}
                </span>
                <span className="mt-1.5 max-w-[260px] text-xs leading-relaxed text-[#223854]">
                  Select one or multiple files to inspect locally in this browser tab.
                </span>
                <span className="mt-4 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 py-1 font-mono text-[11px] text-[#455972]">
                  CSV · XLSX · TXT · PDF · JPG · PNG · WAV · MP4
                </span>
              </button>

              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#0B1F3B] px-4 text-sm font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B] disabled:opacity-50"
                >
                  <FileSearch className="h-4 w-4" />
                  <span>{scanning ? "Scanning…" : "Choose file"}</span>
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={loadSampleUpiScam}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-4 text-sm font-medium text-[#0B1F3B] transition-colors hover:bg-[#E5EEF6] disabled:opacity-50"
                >
                  <span>Try sample scam</span>
                </button>
              </div>
            </div>
          </div>
          <PageStageShowDemo mode="CITIZEN" />
          </>
        ) : (
          /* STATE B: Slim Top Bar + Structured Results Immediately Above the Fold */
          <div className="flex flex-col gap-4">
            {/* Slim Post-Scan Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#223854]">
                <Lock className="h-3.5 w-3.5 text-[#0B1F3B]" />
                <span className="font-medium text-[#0B1F3B]">
                  {result.files.length} {result.files.length === 1 ? "file" : "files"} scanned on
                  device{whisperReports.length > 0 ? " + opt-in Whisper" : ""}
                </span>
                {networkAudit && (
                  <span className="font-mono text-[11px] text-[#455972] tabular-nums">
                    · {networkAudit.externalOriginsCount} external · {networkAudit.scanMs} ms
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 text-xs font-medium text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New scan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    revokeObjectUrls();
                    setResult(null);
                    setFirewallAlerts([]);
                    setWhisperReports([]);
                    setWhisperError(null);
                    setNetworkAudit(null);
                    resetFilters();
                  }}
                  aria-label="Clear results"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 text-xs font-medium text-[#455972] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear
                </button>
                <button
                  type="button"
                  onClick={downloadBundleJson}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 text-xs font-medium text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => setCertOpen(true)}
                  className="pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0B1F3B] px-3 text-xs font-medium text-[#F4F1EA] hover:bg-[#14325B]"
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  1930 Part-A
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]"
              >
                {error}
              </div>
            )}

            {(whisperBusy || whisperError || whisperReports.length > 0) && (
              <section className="rounded-lg border border-line-strong bg-surface p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-ink">
                    <AudioLines className="h-4 w-4 text-teal-800" />
                    Opt-In Speech-to-Text PIN / OTP / CVV Scan (faster-whisper)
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
                              <code className="rounded bg-[#F4F1EA] px-1.5 py-0.5 font-mono text-[10.5px]">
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
              className={`grid grid-cols-1 items-center gap-4 rounded-lg border p-4 sm:p-5 md:grid-cols-[1fr_auto] ${verdictBannerCls}`}
            >
              <div>
                <h1
                  className={`text-lg font-bold tracking-tight sm:text-xl ${verdictHeadingCls}`}
                >
                  {verdictTitle}
                </h1>
                <p className="mt-1 text-xs text-[#223854]">{verdictSubtitle}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-center">
                  <div className="font-mono text-lg font-semibold text-[#0B1F3B] tabular-nums">
                    {result.files.length}
                  </div>
                  <div className="text-[10.5px] text-[#455972]">Files</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-center">
                  <div
                    className={`font-mono text-lg font-semibold tabular-nums ${
                      counts.flagged > 0 ? "text-[#991b1b]" : "text-[#0B1F3B]"
                    }`}
                  >
                    {counts.flagged}
                  </div>
                  <div className="text-[10.5px] text-[#455972]">Flagged</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-center">
                  <div className="font-mono text-lg font-semibold text-[#0B1F3B] tabular-nums">
                    {counts.review + counts.info}
                  </div>
                  <div className="text-[10.5px] text-[#455972]">Check / Info</div>
                </div>
              </div>
            </section>

            {/* Plain-English Readable Summary ("In Simple Words" + Copy button) */}
            <PlainEnglishSummary
              filesCount={result.files.length}
              flaggedCount={counts.flagged}
              reviewCount={counts.review}
              findings={result.findings}
              whisperReports={whisperReports}
            />

            {/* Firewall Alert Banner (Only If Triggered) */}
            {firewallAlerts.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-[#991b1b]/40 border-l-4 border-l-[#991b1b] bg-[#fef2f2] px-4 py-3 text-xs text-[#991b1b]"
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
                <div className="flex flex-wrap items-center gap-1 border-b border-[#BFD3E6]">
                  {tabs.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`relative inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs font-medium transition-colors ${
                          active
                            ? "text-[#0B1F3B] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-[#0B1F3B]"
                            : "text-[#455972] hover:text-[#0B1F3B]"
                        }`}
                      >
                        <span>{tab.label}</span>
                        {typeof tab.count === "number" && (
                          <span className="rounded-md bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10.5px] text-[#223854] tabular-nums">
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
                                ? "border-[#0B1F3B] bg-[#BFD3E6] text-[#0B1F3B]"
                                : "border-[#BFD3E6] bg-[#F4F1EA] text-[#223854] hover:bg-[#E5EEF6]"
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
                              className="inline-flex items-center gap-1 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-medium text-[#0B1F3B]"
                            >
                              {selectedDomain}
                              <X className="h-3 w-3" />
                            </button>
                          )}
                          {selectedFileName && (
                            <button
                              type="button"
                              onClick={() => setSelectedFileId(null)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-medium text-[#0B1F3B]"
                            >
                              {selectedFileName}
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {filteredDetails.length === 0 ? (
                      <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-4 py-8 text-center text-xs text-[#455972]">
                        No findings match this filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#BFD3E6] overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
                        {filteredDetails.map((f) => {
                          const plain = citizenPlainCopy(f);
                          const other = getOtherSideForFinding(f);
                          const isOpen = expandedId === f.finding_id;
                          const primaryPtr = f.evidence_pointers[0];
                          const badgeCls =
                            plain.tone === "alert"
                              ? "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]"
                              : plain.tone === "review"
                                ? "border-[#0B1F3B]/30 bg-[#BFD3E6] text-[#0B1F3B]"
                                : "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]";
                          return (
                            <div key={f.finding_id}>
                              <button
                                type="button"
                                onClick={() => setExpandedId(isOpen ? null : f.finding_id)}
                                aria-expanded={isOpen}
                                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#E5EEF6]/60"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {f.is_alert ? (
                                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#991b1b]" />
                                  ) : (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B1F3B]" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold leading-snug text-[#0B1F3B] sm:text-[13px]">
                                      {plain.headline}
                                    </div>
                                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#455972]">
                                      {primaryPtr?.original_name}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <span
                                    className={`hidden rounded-md border px-2 py-0.5 text-[10.5px] font-medium sm:inline-flex ${badgeCls}`}
                                  >
                                    {plain.badge}
                                  </span>
                                  <ChevronDown
                                    className={`h-4 w-4 text-[#455972] transition-transform ${
                                      isOpen ? "rotate-180" : ""
                                    }`}
                                  />
                                </div>
                              </button>

                              {isOpen && (
                                <div className="space-y-3 border-t border-[#BFD3E6] bg-[#E5EEF6]/40 px-4 py-3.5 text-xs">
                                  <p className="leading-relaxed text-[#223854]">
                                    {plain.explanation}
                                  </p>

                                  {f.is_alert && (
                                    <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2.5">
                                      <div className="text-[11px] font-semibold text-[#0B1F3B]">
                                        Could be harmless if
                                      </div>
                                      <p className="mt-0.5 text-[#223854]">
                                        {other.alternative_explanations[0]}
                                      </p>
                                    </div>
                                  )}

                                  {primaryPtr && (
                                    <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] p-2.5">
                                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                        <span className="font-medium text-[#455972]">
                                          Technical proof
                                        </span>
                                        <code className="rounded bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[#223854]">
                                          {primaryPtr.locator}
                                        </code>
                                      </div>
                                      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[10.5px] text-[#223854]">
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
                            className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]"
                          >
                            <img
                              src={img.vault_copy_path}
                              alt={img.original_name}
                              className="h-48 w-full bg-[#E5EEF6] object-contain"
                            />
                            <div className="flex items-center justify-between gap-2 border-t border-[#BFD3E6] px-3 py-2 text-xs">
                              <span className="truncate font-medium text-[#0B1F3B]">
                                {img.original_name}
                              </span>
                              <span className="shrink-0 font-mono text-[10.5px] text-[#455972]">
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
                  <div className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
                    <div className="flex items-center justify-between border-b border-[#BFD3E6] px-4 py-3">
                      <span className="text-xs font-semibold text-[#0B1F3B]">
                        SHA-256 Fingerprints ({result.files.length})
                      </span>
                      <button
                        type="button"
                        onClick={downloadBundleJson}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0B1F3B] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Save JSON
                      </button>
                    </div>
                    <div className="divide-y divide-[#BFD3E6]">
                      {result.files.map((ef) => (
                        <div
                          key={ef.file_id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#0B1F3B]">
                              {ef.original_name}
                            </div>
                            <div className="text-[11px] text-[#455972]">
                              {humanizeFileType(ef.source_type)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="break-all font-mono text-[11px] text-[#0B1F3B]">
                              {ef.sha256_hash}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyHash(ef.file_id, ef.sha256_hash)}
                              aria-label={`Copy SHA-256 for ${ef.original_name}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#F4F1EA] text-[#455972] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                            >
                              {copiedId === ef.file_id ? (
                                <Check className="h-3.5 w-3.5 text-[#0B1F3B]" />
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

              {/* Right (Sticky 300px): 3-Step Citizen Action Card */}
              <aside className="flex flex-col gap-3 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4 lg:sticky lg:top-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#455972]">
                  Next Steps
                </h2>

                <ol className="space-y-3 text-xs">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#0B1F3B] font-mono text-[10.5px] font-semibold text-[#F4F1EA]">
                      1
                    </span>
                    <div>
                      <div className="font-semibold text-[#0B1F3B]">Keep the original file</div>
                      <p className="mt-0.5 leading-relaxed text-[#223854]">
                        Avoid forwarding as a normal WhatsApp photo. Use Send as Document or email
                        to preserve original details.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#BFD3E6] font-mono text-[10.5px] font-semibold text-[#0B1F3B]">
                      2
                    </span>
                    <div>
                      <div className="font-semibold text-[#0B1F3B]">Match with your bank app</div>
                      <p className="mt-0.5 leading-relaxed text-[#223854]">
                        Confirm the real UTR reference and settled amount in your official bank
                        statement before acting.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#BFD3E6] font-mono text-[10.5px] font-semibold text-[#0B1F3B]">
                      3
                    </span>
                    <div>
                      <div className="font-semibold text-[#0B1F3B]">Report quickly if scammed</div>
                      <p className="mt-0.5 leading-relaxed text-[#223854]">
                        Call Helpline 1930 and keep the Part-A worksheet ready for official
                        reporting.
                      </p>
                    </div>
                  </li>
                </ol>

                <div className="mt-1 flex flex-col gap-2 border-t border-[#BFD3E6] pt-3">
                  <button
                    type="button"
                    onClick={() => setCertOpen(true)}
                    className="pressable inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md bg-[#0B1F3B] px-3 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B]"
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    1930 &amp; BSA Part-A Worksheet
                  </button>
                  <a
                    href="tel:1930"
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-3 text-xs font-semibold text-[#991b1b] transition-colors hover:bg-[#991b1b] hover:text-[#F4F1EA]"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Call Helpline 1930
                  </a>
                </div>
              </aside>
            </div>

            {/* Collapsed Technical & Legal Limits Footer */}
            <div className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
              <button
                type="button"
                aria-expanded={showLimits}
                onClick={() => setShowLimits((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between px-4 py-2 text-left text-xs font-medium text-[#223854] hover:bg-[#E5EEF6]/60 hover:text-[#0B1F3B]"
              >
                <span>Scan scope &amp; forensic limits</span>
                <ChevronDown
                  className={`h-4 w-4 text-[#455972] transition-transform ${
                    showLimits ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showLimits && (
                <div className="space-y-2 border-t border-[#BFD3E6] px-4 py-3 text-xs leading-relaxed text-[#223854]">
                  <p>
                    <strong className="text-[#0B1F3B]">Local execution:</strong> Runs in browser
                    under{" "}
                    <code className="font-mono">
                      connect-src &apos;self&apos;; form-action &apos;none&apos;
                    </code>
                    .
                  </p>
                  <p>
                    <strong className="text-[#0B1F3B]">Scope of checks:</strong> Alerts are
                    indicators for verification — never standalone proof of tampering or innocence.
                    SHA-256 locks post-intake integrity only.
                  </p>
                  <p>
                    <strong className="text-[#0B1F3B]">BSA Sec. 63(4) draft:</strong> The downloaded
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
