"use client";

import React, { useEffect, useState } from "react";
import {
  AudioLines,
  Check,
  CheckCircle2,
  Copy,
  FileSearch,
  FileText,
  Landmark,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Upload,
} from "lucide-react";

type DemoMode = "CITIZEN" | "WORKBENCH";
type Beat = 0 | 1 | 2; // 0 = drag/upload file, 1 = click scan / processing, 2 = proper output

interface DemoTabSpec {
  id: string;
  label: string;
  url: string;
  fileName: string;
  fileMeta: string;
  scanBtnLabel: string;
  scanningLabel: string;
  verdictTone: "red" | "emerald" | "amber";
  verdictLabel: string;
  verdictTitle: string;
  metricA: { k: string; v: string };
  metricB: { k: string; v: string };
  plainText: string;
  visualType: "diff" | "enf" | "whisper" | "triage" | "money" | "vault";
  footerCaption: string;
  icon: React.ReactNode;
}

const CITIZEN_TABS: DemoTabSpec[] = [
  {
    id: "receipt",
    label: "Receipt & PDF Check",
    url: "sakshyatrace.vercel.app/verify",
    fileName: "receipt_forged_45k.pdf",
    fileMeta: "PDF · 142 KB + bank_statement.csv",
    scanBtnLabel: "Scan Locally",
    scanningLabel: "Checking PDF & bank ledger…",
    verdictTone: "red",
    verdictLabel: "Flagged",
    verdictTitle: "Amount mismatch found",
    metricA: { k: "Receipt", v: "₹45,000" },
    metricB: { k: "Bank CSV", v: "₹4,500" },
    plainText:
      "The PDF claims ₹45,000, but your bank statement settled only ₹4,500. Do not rely on the screenshot — verify in your bank app.",
    visualType: "diff",
    footerCaption: "Watch how a receipt + bank CSV are checked locally with zero upload.",
    icon: <FileText className="h-3.5 w-3.5" />,
  },
  {
    id: "enf",
    label: "50 Hz Frequency (ENF)",
    url: "sakshyatrace.vercel.app/verify",
    fileName: "call_recording.mp4",
    fileMeta: "MP4 · 48s · 100/200 Hz hum",
    scanBtnLabel: "Extract 50 Hz",
    scanningLabel: "Matching Indian 50 Hz grid…",
    verdictTone: "emerald",
    verdictLabel: "Continuous",
    verdictTitle: "Matches India 50 Hz power grid",
    metricA: { k: "Harmonic SNR", v: "21.4 dB" },
    metricB: { k: "Splice Jumps", v: "0 cuts" },
    plainText:
      "The faint power-line hum inside this clip stays smooth from start to end. Even after WhatsApp strips metadata, cuts stand out as sharp jumps.",
    visualType: "enf",
    footerCaption: "50 Hz / 100 Hz / 200 Hz harmonics verify recording continuity.",
    icon: <AudioLines className="h-3.5 w-3.5" />,
  },
  {
    id: "whisper",
    label: "Spoken PIN / OTP Scan",
    url: "sakshyatrace.vercel.app/verify",
    fileName: "scam_call.mp4",
    fileMeta: "MP4 · 21s · faster-whisper (self-hosted)",
    scanBtnLabel: "Scan Speech",
    scanningLabel: "Transcribing & masking secrets…",
    verdictTone: "amber",
    verdictLabel: "PIN Flagged",
    verdictTitle: "Spoken 6-digit PIN detected",
    metricA: { k: "Timestamp", v: "0:16–0:21" },
    metricB: { k: "Digits", v: "••••••" },
    plainText:
      "Someone read a 6-digit PIN aloud in the clip. Digits are automatically masked with •••••• and the temp file is deleted immediately.",
    visualType: "whisper",
    footerCaption: "Self-hosted speech scan flags spoken PIN, OTP, or CVV disclosures.",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
  },
];

const WORKBENCH_TABS: DemoTabSpec[] = [
  {
    id: "triage",
    label: "Triage & Other Side",
    url: "sakshyatrace.vercel.app/workbench",
    fileName: "CASE-SYN-001 · FND-001",
    fileMeta: "Confidence: HIGH · Bank CSV row #4",
    scanBtnLabel: "Review Finding",
    scanningLabel: "Loading competing hypotheses…",
    verdictTone: "amber",
    verdictLabel: "Needs Sign-Off",
    verdictTitle: "Confirm or reject with rationale",
    metricA: { k: "Option A", v: "Confirm Lead" },
    metricB: { k: "Option B", v: "The Other Side" },
    plainText:
      "Every alert pairs the suspicious signal with a benign alternative explanation before an officer locks their decision in the SHA-256 chain.",
    visualType: "triage",
    footerCaption: "No black-box verdicts: AI acts strictly as decision support.",
    icon: <FileSearch className="h-3.5 w-3.5" />,
  },
  {
    id: "money",
    label: "Money Trail Tracer",
    url: "sakshyatrace.vercel.app/workbench",
    fileName: "mule_ledger.csv",
    fileMeta: "FIFO · Pro-Rata · LIBR victim-rupee math",
    scanBtnLabel: "Trace Rupees",
    scanningLabel: "Computing proportional hold range…",
    verdictTone: "emerald",
    verdictLabel: "Calculated",
    verdictTitle: "Proportional lien hold ready",
    metricA: { k: "Safe Floor", v: "₹18,000" },
    metricB: { k: "Upper Cap", v: "₹45,000" },
    plainText:
      "When victim funds mix with clean money in a mule account, the tracer computes a defensible hold range instead of freezing innocent savings.",
    visualType: "money",
    footerCaption: "Deterministic FIFO, Pro-Rata, and LIBR calculations across hops.",
    icon: <Landmark className="h-3.5 w-3.5" />,
  },
  {
    id: "vault",
    label: "BSA §63(4) Hash Vault",
    url: "sakshyatrace.vercel.app/workbench",
    fileName: "audit_bundle.json",
    fileMeta: "8 files locked · SHA-256 chain valid",
    scanBtnLabel: "Export Draft",
    scanningLabel: "Signing SHA-256 chain…",
    verdictTone: "emerald",
    verdictLabel: "Chain Valid",
    verdictTitle: "Unsigned BSA §63(4) draft ready",
    metricA: { k: "Files Hashed", v: "8 / 8" },
    metricB: { k: "Tamper Check", v: "PASS" },
    plainText:
      "Exports hashes, source pointers, and officer reviews into an offline-verifiable JSON bundle you can verify anytime with verify_bundle.py.",
    visualType: "vault",
    footerCaption: "Read-only evidence vault with tamper-evident decision logging.",
    icon: <Lock className="h-3.5 w-3.5" />,
  },
];

const VERDICT_TONES = {
  red: {
    box: "border-red-200 bg-red-50/70",
    badge: "border-red-200 bg-[#F4F1EA] text-red-800",
    title: "text-red-950",
  },
  emerald: {
    box: "border-emerald-200 bg-emerald-50/70",
    badge: "border-emerald-200 bg-[#F4F1EA] text-emerald-800",
    title: "text-emerald-950",
  },
  amber: {
    box: "border-amber-200 bg-amber-50/70",
    badge: "border-amber-200 bg-[#F4F1EA] text-amber-900",
    title: "text-amber-950",
  },
} as const;

function AnimatedCursor({ beat }: { beat: Beat }) {
  // Position percentages inside the mock browser viewport
  const pos =
    beat === 0
      ? { left: "38%", top: "40%" } // hovering/dragging over dropzone
      : beat === 1
        ? { left: "77%", top: "54%" } // clicking Scan button
        : { left: "78%", top: "76%" }; // pointing at the Copy/Output card

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-30 transition-all duration-700 ease-out"
      style={{ left: pos.left, top: pos.top }}
    >
      {/* Click ripple on beat 1 */}
      {beat === 1 && (
        <span className="absolute -top-2 -left-2 h-8 w-8 animate-ping rounded-full bg-[#0B1F3B]/30" />
      )}
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        className="drop-shadow-md transition-transform duration-200"
        style={{ transform: beat === 1 ? "scale(0.88)" : "scale(1)" }}
      >
        <path
          d="M5 3l14 9-6.2 1.3L9.5 19.5 5 3z"
          fill="#0f172a"
          stroke="#ffffff"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function OutputVisual({ type }: { type: DemoTabSpec["visualType"] }) {
  if (type === "enf") {
    return (
      <div className="rounded-md border border-[#BFD3E6] bg-[#E5EEF6] p-2.5">
        <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#455972]">
          <span>50 Hz Grid Reference vs Clip (100/200 Hz)</span>
          <span className="font-semibold text-emerald-700">r = 0.9489</span>
        </div>
        <svg viewBox="0 0 320 56" className="h-12 w-full" aria-hidden="true">
          <line x1="0" y1="28" x2="320" y2="28" stroke="#cbd5e1" strokeDasharray="4 4" />
          <path
            d="M0,34 L28,28 L56,31 L84,22 L112,26 L140,18 L168,24 L196,19 L224,27 L252,21 L280,25 L320,20"
            fill="none"
            stroke="#0e6b7e"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M0,35 L28,29 L56,30 L84,23 L112,25 L140,19 L168,25 L196,20 L224,26 L252,22 L280,24 L320,21"
            fill="none"
            stroke="#1a3e6f"
            strokeWidth="1.4"
            strokeDasharray="4 3"
          />
        </svg>
      </div>
    );
  }
  if (type === "whisper") {
    return (
      <div className="space-y-1.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] p-2.5 font-mono text-[10.5px] text-[#223854]">
        <div>
          <span className="mr-2 text-[#64748b]">[0:04–0:06]</span>
          Random PIN type <span className="rounded bg-red-100 px-1 text-red-900">••••••</span>
        </div>
        <div>
          <span className="mr-2 text-[#64748b]">[0:16–0:21]</span>
          My city PIN is <span className="rounded bg-red-100 px-1 text-red-900">••••••</span>
        </div>
      </div>
    );
  }
  if (type === "diff") {
    return (
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-2">
          <div className="font-mono text-[9.5px] uppercase text-red-700">Forged Receipt</div>
          <div className="font-mono text-sm font-bold text-red-950">₹45,000</div>
        </div>
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2">
          <div className="font-mono text-[9.5px] uppercase text-emerald-700">Bank Ledger CSV</div>
          <div className="font-mono text-sm font-bold text-emerald-950">₹4,500</div>
        </div>
      </div>
    );
  }
  if (type === "money") {
    return (
      <div className="space-y-1.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] p-2.5">
        <div className="flex justify-between font-mono text-[10px] text-[#455972]">
          <span>Proportional Lien Window</span>
          <span className="font-semibold text-[#0B1F3B]">LIBR → FIFO</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
          <div className="h-full w-3/5 rounded-full bg-[#0B1F3B]" />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2.5 py-2 font-mono text-[10px] text-[#223854]">
      <span className="inline-flex items-center gap-1.5">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
        sha256:9f84…c21a
      </span>
      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
        Chain Valid
      </span>
    </div>
  );
}

export function PageStageShowDemo({ mode }: { mode: DemoMode }) {
  const tabs = mode === "CITIZEN" ? CITIZEN_TABS : WORKBENCH_TABS;
  const [activeIdx, setActiveIdx] = useState(0);
  const [beat, setBeat] = useState<Beat>(0);
  const [playing, setPlaying] = useState(true);
  const [copiedDemo, setCopiedDemo] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      setBeat(2);
      return;
    }

    const delayMs = beat === 0 ? 1900 : beat === 1 ? 1500 : 3800;
    const id = window.setTimeout(() => {
      if (beat < 2) {
        setBeat((b) => (b + 1) as Beat);
      } else {
        setBeat(0);
        setActiveIdx((prev) => (prev + 1) % tabs.length);
      }
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [playing, beat, activeIdx, tabs.length]);

  useEffect(() => {
    if (beat !== 2) setCopiedDemo(false);
  }, [beat, activeIdx]);

  const current = tabs[activeIdx] ?? tabs[0];
  const tone = VERDICT_TONES[current.verdictTone];
  const kicker =
    mode === "CITIZEN"
      ? "CITIZEN WALKTHROUGH · ANIMATED DEMO"
      : "INVESTIGATOR WALKTHROUGH · ANIMATED DEMO";
  const heading =
    mode === "CITIZEN"
      ? "Watch How Upload, Scan & Plain-English Output Work"
      : "Watch How Triage, Money Trail & Hash Vault Work";

  const selectTab = (idx: number) => {
    setActiveIdx(idx);
    setBeat(0);
  };

  return (
    <section
      aria-label={heading}
      className="mt-6 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5 sm:p-6"
    >
      {/* Header + Tabs */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#0B1F3B]">
            {kicker}
          </div>
          <h2 className="mt-1 text-base font-bold tracking-tight text-[#0B1F3B] sm:text-lg">
            {heading}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Demo workflows">
          {tabs.map((tab, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(idx)}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[#0f172a] bg-[#0f172a] text-[#ffffff]"
                    : "border-[#BFD3E6] bg-[#E5EEF6] text-[#223854] hover:border-[#94a3b8] hover:text-[#0B1F3B]"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Browser Stage */}
      <div className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#e9edf2] p-3 sm:p-5">
        <div className="relative mx-auto max-w-3xl overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] shadow-sm">
          {/* Animated mouse cursor */}
          <AnimatedCursor beat={beat} />

          {/* Mock Chrome Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#BFD3E6] bg-[#E5EEF6] px-3 py-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-0.5 font-mono text-[10.5px] text-[#455972]">
              <Lock className="h-2.5 w-2.5 text-[#0B1F3B]" />
              {current.url}
            </div>
            <span className="font-mono text-[10px] font-semibold text-[#64748b]">
              Step {beat + 1}/3
            </span>
          </div>

          {/* Interactive Body */}
          <div className="min-h-[250px] space-y-4 p-4 sm:p-5">
            {/* Step Progress Rail */}
            <div className="grid grid-cols-3 gap-2">
              {["1. Drop file", "2. Run check", "3. Plain output"].map((lbl, idx) => {
                const done = idx < beat;
                const active = idx === beat;
                return (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setBeat(idx as Beat);
                    }}
                    className={`rounded-md border px-2 py-1 text-center font-mono text-[10.5px] font-semibold transition-colors ${
                      active
                        ? "border-[#1a3e6f] bg-[#BFD3E6] text-[#0B1F3B]"
                        : done
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-[#BFD3E6] bg-[#E5EEF6] text-[#64748b]"
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>

            {/* BEAT 0 & 1: Dropzone + Scan Button */}
            {beat < 2 ? (
              <div className="space-y-3">
                <div
                  className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-all duration-500 ${
                    beat === 0
                      ? "border-[#1a3e6f] bg-[#BFD3E6]/55"
                      : "border-emerald-300 bg-emerald-50/40"
                  }`}
                >
                  <Upload
                    className={`mb-2 h-6 w-6 transition-transform duration-500 ${
                      beat === 0 ? "-translate-y-1 text-[#0B1F3B]" : "text-emerald-700"
                    }`}
                  />
                  {/* Floating dragged file chip */}
                  <div
                    className={`inline-flex items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-1.5 shadow-sm transition-all duration-700 ${
                      beat === 0 ? "-translate-y-1 scale-105" : "translate-y-0 scale-100"
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5 text-[#0B1F3B]" />
                    <span className="font-mono text-xs font-semibold text-[#0B1F3B]">
                      {current.fileName}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-[#455972]">{current.fileMeta}</p>

                  {/* Upload / Scan Progress Bar */}
                  <div className="mt-3 h-1.5 w-52 overflow-hidden rounded-full bg-[#e2e8f0]">
                    <div
                      className="h-full rounded-full bg-[#0B1F3B] transition-all duration-700 ease-out"
                      style={{ width: beat === 0 ? "45%" : "100%" }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-[#455972]">
                    {beat === 0 ? "Ready to scan locally…" : current.scanningLabel}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold text-[#ffffff] transition-all duration-200 ${
                      beat === 1 ? "scale-95 bg-[#122d52]" : "bg-[#0B1F3B]"
                    }`}
                  >
                    {beat === 1 && (
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    )}
                    {beat === 1 ? "Scanning…" : current.scanBtnLabel}
                  </span>
                </div>
              </div>
            ) : (
              /* BEAT 2: Proper Structured Output View */
              <div className="space-y-3">
                <div className={`rounded-lg border p-3.5 ${tone.box}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${tone.badge}`}
                      >
                        {current.verdictLabel}
                      </span>
                      <span className={`text-sm font-bold ${tone.title}`}>
                        {current.verdictTitle}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10.5px]">
                      <span className="rounded bg-[#F4F1EA] px-2 py-0.5 text-[#223854]">
                        {current.metricA.k}: <strong>{current.metricA.v}</strong>
                      </span>
                      <span className="rounded bg-[#F4F1EA] px-2 py-0.5 text-[#223854]">
                        {current.metricB.k}: <strong>{current.metricB.v}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <OutputVisual type={current.visualType} />

                <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] p-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#0B1F3B]">
                      In Simple Words
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                      {current.plainText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCopiedDemo(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1F3B] hover:bg-[#BFD3E6]"
                  >
                    {copiedDemo ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy text
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Controls & Caption */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#455972]">
        <span>{current.footerCaption}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-1 font-mono text-[10.5px] font-medium text-[#223854] hover:bg-[#BFD3E6]"
          >
            {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            onClick={() => {
              setBeat(0);
              setPlaying(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-1 font-mono text-[10.5px] font-medium text-[#223854] hover:bg-[#BFD3E6]"
          >
            <RotateCcw className="h-3 w-3" />
            Replay
          </button>
        </div>
      </div>
    </section>
  );
}
