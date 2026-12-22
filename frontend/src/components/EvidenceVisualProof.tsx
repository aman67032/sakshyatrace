"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileWarning,
  Image as ImageIcon,
  Maximize2,
  Play,
  Volume2,
  X,
} from "lucide-react";
import type { EnfPlotData, EvidenceFile, Finding } from "@/lib/types";
import { EnfChart, type EnfChartHandle } from "@/components/EnfChart";
import { VideoForensicInspector } from "@/components/VideoForensicInspector";
import { analyzeImagePixels, type PixelForensicReport } from "@/lib/pixelForensics";

interface EvidenceVisualProofProps {
  finding: Finding;
  enfPlot: EnfPlotData | null;
  files: EvidenceFile[];
}

export function EvidenceVisualProof({
  finding,
  enfPlot,
  files,
}: EvidenceVisualProofProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const chartRef = useRef<EnfChartHandle>(null);
  const quickLookRef = useRef<HTMLDialogElement>(null);
  const [showEla, setShowEla] = useState(false);
  const [pixelReport, setPixelReport] = useState<PixelForensicReport | null>(null);
  const [pixelBusy, setPixelBusy] = useState(false);

  const runElaToggle = async (imgUrl: string) => {
    if (showEla) {
      setShowEla(false);
      return;
    }
    if (!pixelReport && !pixelBusy) {
      setPixelBusy(true);
      try {
        const rep = await analyzeImagePixels(imgUrl);
        setPixelReport(rep);
      } catch {
        setPixelReport(null);
      } finally {
        setPixelBusy(false);
      }
    }
    setShowEla(true);
  };

  const firstFileId = finding.evidence_pointers[0]?.file_id;
  const matchedFile = files.find((f) => f.file_id === firstFileId);
  const rawUrl = matchedFile?.vault_copy_path.startsWith("blob:")
    ? matchedFile.vault_copy_path
    : firstFileId
      ? `/api/files/${encodeURIComponent(firstFileId)}/raw`
      : null;

  const seekAndPlayAudio = (sec: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    chartRef.current?.setPlayheadSec(sec);
    void el.play().catch(() => {
      // Autoplay may be rejected if triggered outside gesture; seek still succeeded.
    });
  };

  if (finding.category === "CONTRADICTION") {
    const claimed = Number(finding.metadata?.claimed_inr ?? 45000);
    const ledger = Number(finding.metadata?.ledger_inr ?? 4500);
    const diff = Math.abs(claimed - ledger);
    const utr = String(finding.metadata?.utr_ref ?? "UTR4288109921");

    const p0 = finding.evidence_pointers[0];
    const p1 = finding.evidence_pointers[1];
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-red-200 bg-white p-3.5">
            <div className="text-xs font-semibold text-red-800">What the claim source says</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              ₹{claimed.toLocaleString("en-IN")}
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              In <span className="font-mono">{p0?.original_name ?? "claim file"}</span> (
              {p0?.locator ?? "source"})
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-white p-3.5">
            <div className="text-xs font-semibold text-emerald-800">What the bank ledger shows</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              ₹{ledger.toLocaleString("en-IN")}
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Entry in <span className="font-mono">{p1?.original_name ?? "bank CSV"}</span> (
              {p1?.locator ?? "row"})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-950">
          <span className="font-semibold">
            Difference on {utr}: ₹{diff.toLocaleString("en-IN")} discrepancy
          </span>
          <span className="text-red-800">Same UTR reference used in both records</span>
        </div>
      </div>
    );
  }

  if (finding.category === "METADATA_TAMPER") {
    const isImage =
      finding.finding_id.startsWith("FND-IMG-") ||
      finding.evidence_pointers.some((p) => p.locator.startsWith("image:"));
    const producer = finding.metadata?.producer
      ? String(finding.metadata.producer)
      : isImage
        ? "Image editor tag"
        : "Not recorded";
    const spoofReasons = Array.isArray(finding.metadata?.spoof_reasons)
      ? (finding.metadata.spoof_reasons as string[])
      : [];
    const deltaHrs =
      typeof finding.metadata?.mod_delta_hours === "number"
        ? `+${finding.metadata.mod_delta_hours.toFixed(1)} hours later`
        : isImage && finding.metadata?.chroma_subsampling
          ? `${String(finding.metadata.chroma_subsampling)}${finding.metadata.estimated_q2 ? ` · Q≈${String(finding.metadata.estimated_q2)}` : ""}`
          : "Not recorded";
    const fonts = Array.isArray(finding.metadata?.fonts)
      ? (finding.metadata.fonts as string[]).join(", ")
      : isImage
        ? String(finding.metadata?.sof_type ?? "JPEG bitstream")
        : "Not recorded";

    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-[11px] font-medium text-slate-500">
              {isImage ? "Encoder / Signature" : "Editing software"}
            </div>
            <div className="mt-1 text-xs font-semibold text-red-800">{producer}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-[11px] font-medium text-slate-500">
              {isImage ? "Chroma & DQT Quality" : "Modified after creation"}
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-red-800 tabular-nums">
              {deltaHrs}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-[11px] font-medium text-slate-500">
              {isImage ? "Frame Marker (SOF)" : "Overlaid text fonts"}
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-900">{fonts}</div>
          </div>
        </div>
        {spoofReasons.length > 0 && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-950">
            <span className="font-semibold">Bitstream discrepancy: </span>
            {spoofReasons.join(" · ")}
          </div>
        )}

        {rawUrl && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <FileWarning className="h-4 w-4 text-red-700" strokeWidth={1.75} />
              <span>
                {isImage
                  ? "Inspect the vaulted image copy directly in your browser."
                  : "Inspect the vaulted PDF copy directly in your browser."}
              </span>
            </div>
            <a
              href={rawUrl}
              target="_blank"
              rel="noreferrer"
              className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#1F497D] hover:bg-slate-100"
            >
              {isImage ? "Open image" : "Open PDF receipt"}
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
            </a>
          </div>
        )}
      </div>
    );
  }

  if (
    finding.category === "ENF_TIMESTAMP_RECOVERED" ||
    finding.category === "ENF_SPLICE_DETECTED"
  ) {
    const cutSec = enfPlot?.splice_sec ?? 91.0;
    const seekStartSec = Math.max(0, cutSec - 3);
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        {rawUrl && (
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Volume2 className="h-4 w-4 text-teal-700" strokeWidth={1.75} />
                Listen to vaulted audio clip ({finding.evidence_pointers[0]?.original_name})
              </span>
              {finding.category === "ENF_SPLICE_DETECTED" && (
                <button
                  type="button"
                  onClick={() => seekAndPlayAudio(seekStartSec)}
                  className="pressable inline-flex min-h-[30px] items-center gap-1 rounded border border-red-200 bg-red-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-red-800 hover:bg-red-100"
                >
                  <Play className="h-3 w-3" />
                  Jump to splice ({Math.floor(seekStartSec / 60)}:
                  {String(Math.floor(seekStartSec % 60)).padStart(2, "0")})
                </button>
              )}
            </div>
            <audio
              ref={audioRef}
              key={firstFileId}
              controls
              preload="metadata"
              src={rawUrl}
              onTimeUpdate={(e) => {
                chartRef.current?.setPlayheadSec(e.currentTarget.currentTime);
              }}
              className="w-full"
            />
          </div>
        )}

        {enfPlot && (
          <EnfChart
            chartRef={chartRef}
            data={enfPlot}
            onSeekAudio={(sec) => seekAndPlayAudio(sec)}
          />
        )}
      </div>
    );
  }

  if (
    finding.category === "BENIGN_REENCODE_WARNING" ||
    finding.category === "PIXEL_FORENSIC_ANOMALY"
  ) {
    const imgFile = files.find((f) => f.file_id === firstFileId);
    const isPdf = imgFile?.source_type === "PDF_DOC";
    const isPixelAlert = finding.category === "PIXEL_FORENSIC_ANOMALY";
    const sofMeta = typeof finding.metadata?.sof_type === "string" ? finding.metadata.sof_type : null;
    const chromaMeta =
      typeof finding.metadata?.chroma_subsampling === "string" ? finding.metadata.chroma_subsampling : null;
    const q2Meta = typeof finding.metadata?.estimated_q2 === "number" ? finding.metadata.estimated_q2 : null;
    const q1Meta =
      typeof finding.metadata?.estimated_pre_wa_q1 === "number" ? finding.metadata.estimated_pre_wa_q1 : null;
    return (
      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-[180px_minmax(0,1fr)]">
        {rawUrl && (
          <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
            {isPdf ? (
              <a
                href={rawUrl}
                target="_blank"
                rel="noreferrer"
                className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#1F497D] hover:bg-slate-100"
              >
                Open PDF
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => quickLookRef.current?.showModal()}
                className="pressable group relative flex flex-col items-center rounded focus-visible:outline-2"
                aria-label="Enlarge image Quick Look"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={rawUrl}
                  alt={imgFile?.original_name ?? "Image preview"}
                  className="max-h-56 w-auto rounded object-contain"
                />
                <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-slate-600 group-hover:text-[#1F497D]">
                  <Maximize2 className="h-3 w-3" />
                  Quick Look · {imgFile?.original_name}
                </span>
              </button>
            )}

            {!isPdf && (
              <dialog
                ref={quickLookRef}
                aria-label="Image Quick Look"
                onClick={(e) => {
                  if (e.target === e.currentTarget) quickLookRef.current?.close();
                }}
                className="dialog-material m-auto max-w-2xl rounded-xl border border-slate-200 bg-white/95 p-4 text-slate-900 shadow-xl backdrop-blur-md"
              >
                <div className="mb-3 flex items-center justify-between gap-4 border-b border-slate-200 pb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <ImageIcon className="h-4 w-4 text-[#1F497D]" />
                    {imgFile?.original_name ?? "Image preview"}
                  </span>
                  <button
                    type="button"
                    onClick={() => quickLookRef.current?.close()}
                    className="pressable inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    aria-label="Close Quick Look"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={rawUrl}
                  alt={imgFile?.original_name ?? "Full resolution image"}
                  className="max-h-[75vh] w-auto rounded object-contain"
                />
              </dialog>
            )}
          </div>
        )}

        <div className="flex flex-col justify-center gap-2.5">
          {!isPdf && (sofMeta || chromaMeta || q2Meta) && (
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {sofMeta && (
                <span className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700">
                  {sofMeta}
                </span>
              )}
              {chromaMeta && chromaMeta !== "N/A" && (
                <span className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700">
                  Chroma {chromaMeta}
                </span>
              )}
              {q2Meta !== null && (
                <span className="rounded border border-slate-300 bg-white px-2 py-0.5 text-slate-700">
                  DQT Q2≈{q2Meta}
                </span>
              )}
              {q1Meta !== null && (
                <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                  Pre-WA Q1≈{q1Meta} recovered
                </span>
              )}
            </div>
          )}
          <div
            className={`rounded-lg border p-3 text-xs leading-relaxed ${
              isPixelAlert
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-blue-200 bg-blue-50 text-blue-950"
            }`}
          >
            <p className="font-semibold">
              {isPixelAlert
                ? "Pre-recompression 8×8 DCT Double-Quantization indicator:"
                : isPdf
                  ? "PDF metadata note:"
                  : "Forensic boundary on stripped EXIF:"}
            </p>
            <p className="mt-1">
              {isPixelAlert
                ? finding.summary
                : isPdf
                  ? "No Canva, Photoshop, or GIMP editor signature was found in this PDF's metadata."
                  : "WhatsApp permanently strips EXIF/XMP tags and re-encodes into JFIF. Missing EXIF neither proves tampering nor guarantees authenticity — SakshyaTrace audits JFIF DQT/subsampling headers and 8×8 DCT Double-Quantization combs directly."}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-white p-3 text-xs text-slate-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" strokeWidth={2} />
            <span>
              Cross-check any referenced UTR or amount directly against the official bank statement
              before confirming or dismissing.
            </span>
          </div>
          {!isPdf && rawUrl && (
            <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  Pixel &amp; 8×8 DCT forensics (ELA + DJPEG Q1 recovery + Copy-Move)
                </span>
                <button
                  type="button"
                  onClick={() => runElaToggle(rawUrl)}
                  disabled={pixelBusy}
                  className="pressable rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#1F497D] hover:bg-slate-100 disabled:opacity-50"
                >
                  {pixelBusy ? "Analyzing…" : showEla ? "Hide forensic maps" : "Run ELA & DCT maps"}
                </button>
              </div>
              {showEla && pixelReport && (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Edge-Normalized ELA (Q=0.90)
                      </span>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={pixelReport.elaHeatmapDataUrl}
                        alt="Edge-normalized ELA heatmap"
                        className="max-h-52 w-auto rounded border border-slate-200 object-contain"
                      />
                    </div>
                    {pixelReport.djpegHeatmapDataUrl && (
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                          8×8 DCT Double-Quantization Map (Q1≈{pixelReport.estimatedPreWaQ1})
                        </span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={pixelReport.djpegHeatmapDataUrl}
                          alt="8x8 DCT Double-Quantization splice localization map"
                          className="max-h-52 w-auto rounded border border-amber-300 object-contain"
                        />
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600">{pixelReport.summary}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (finding.category === "ENF_LOW_SNR_INCONCLUSIVE") {
    const snr = Number(finding.metadata?.snr_db_median ?? 4.2);
    const scale = Math.max(0.08, Math.min(1, snr / 15.0));
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        {rawUrl && (
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <Volume2 className="h-4 w-4 text-slate-600" strokeWidth={1.75} />
              Outdoor / noisy audio sample ({finding.evidence_pointers[0]?.original_name})
            </span>
            <audio key={firstFileId} controls preload="metadata" src={rawUrl} className="w-full" />
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">50 Hz power-grid signal clarity</span>
            <span className="font-mono font-semibold text-amber-800 tabular-nums">
              {snr.toFixed(1)} dB (needs ≥ 6.5 dB)
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full w-full origin-left rounded-full bg-amber-600 transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{ transform: `scaleX(${scale.toFixed(3)})` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Outdoor wind and street noise drowned out mains hum. SakshyaTrace marked this
            inconclusive instead of guessing an unreliable timestamp.
          </p>
        </div>
      </div>
    );
  }

  if (finding.category === "AMBIGUOUS_TZ") {
    const rawTs = typeof finding.metadata?.ts_raw === "string" ? finding.metadata.ts_raw : null;
    const fmt = (ms: number) =>
      new Date(ms).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }) + " IST";
    let optA = "Raw time + 05:30 offset";
    let optB = "Raw time as local IST";
    if (rawTs) {
      const asUtc = Date.parse(rawTs.endsWith("Z") ? rawTs : `${rawTs}Z`);
      const asIst = Date.parse(`${rawTs}+05:30`);
      if (!Number.isNaN(asUtc)) optA = fmt(asUtc);
      if (!Number.isNaN(asIst)) optB = fmt(asIst);
    }
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-amber-300 bg-white p-3.5">
            <div className="text-xs font-semibold text-amber-900">Option A: Raw time was UTC</div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
              {optA}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Adds +5h 30m to align with IST records.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="text-xs font-semibold text-slate-700">Option B: Raw time was IST</div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
              {optB}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Uses the raw CDR timestamp without offset shift.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
          <span>Confirm the telecom operator&apos;s export timezone before relying on this row.</span>
        </div>
      </div>
    );
  }

  if (finding.category === "CODED_SLANG_CLAIM") {
    const slang = String(finding.metadata?.slang_term ?? "2 peti");
    const cand = Number(finding.metadata?.candidate_inr ?? 200000);
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-amber-300 bg-white p-3.5">
            <div className="text-xs font-semibold text-amber-900">Raw Hinglish chat phrase</div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-900">&ldquo;{slang}&rdquo;</div>
            <p className="mt-1 text-xs text-slate-600">
              Kept out of automated ledger totals until human dialect confirmation.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="text-xs font-semibold text-slate-700">Candidate dialect value</div>
            <div className="mt-1 font-mono text-lg font-bold text-[#1F497D] tabular-nums">
              ~₹{cand.toLocaleString("en-IN")}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Common colloquial scale: 1 peti = ₹1,00,000 · 1 khoka = ₹1,00,00,000.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (finding.category === "VIDEO_GRID_PRIVACY_AUDIT") {
    const videoSrc = rawUrl ?? "/sakshyatrace-demo.mp4";
    const gps = finding.metadata?.gps_coordinates ? String(finding.metadata.gps_coordinates) : null;
    const encs = Array.isArray(finding.metadata?.encoder_signatures)
      ? (finding.metadata.encoder_signatures as string[])
      : ["Inspected Container"];
    return (
      <VideoForensicInspector
        videoUrl={videoSrc}
        fileName={finding.evidence_pointers[0]?.original_name ?? "video_evidence.mp4"}
        mode="POLICE_TRIAGE"
        containerReport={{
          gpsCoordinates: gps,
          gpsByteOffset:
            typeof finding.metadata?.gps_byte_offset === "number"
              ? finding.metadata.gps_byte_offset
              : null,
          hasGpsAtom: Boolean(gps),
          encoderSignatures: encs,
          gpsStrippedByPlatform: Boolean(finding.metadata?.gps_stripped_by_platform),
        }}
      />
    );
  }

  // TIMELINE_GAP
  const gapHours = Number(finding.metadata?.gap_hours ?? 0);
  const calls = Number(finding.metadata?.hidden_cdr_count ?? 0);
  const gapAmt =
    typeof finding.metadata?.gap_amount_inr === "number"
      ? ` + ₹${finding.metadata.gap_amount_inr.toLocaleString("en-IN")} transfer`
      : "";
  const gapLabel = finding.evidence_pointers[0]?.locator ?? "chat gap";
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_1.3fr_auto_1fr]">
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
          <div className="font-mono text-xs font-bold text-slate-900">{gapLabel}</div>
          <div className="mt-1 text-[11px] text-slate-600">Gap start</div>
        </div>
        <ArrowRight className="mx-auto hidden h-4 w-4 text-slate-400 sm:block" />
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-center">
          <div className="inline-flex items-center gap-1 font-mono text-xs font-bold text-amber-950">
            <Clock className="h-3.5 w-3.5 text-amber-700" />
            {gapHours.toFixed(1)} hrs chat silence
          </div>
          <div className="mt-1 text-[11px] font-medium text-amber-900">
            {calls} voice calls{gapAmt} during this window
          </div>
        </div>
        <ArrowRight className="mx-auto hidden h-4 w-4 text-slate-400 sm:block" />
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
          <div className="font-mono text-xs font-bold text-slate-900">
            {finding.evidence_pointers[0]?.original_name ?? "Chat export"}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">Chat resumed</div>
        </div>
      </div>
    </div>
  );
}
