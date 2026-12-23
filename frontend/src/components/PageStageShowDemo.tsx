"use client";

import React, { useEffect, useState } from "react";
import {
  AudioLines,
  CheckCircle2,
  FileSearch,
  FileText,
  Landmark,
  Lock,
  ShieldAlert,
} from "lucide-react";

type DemoMode = "CITIZEN" | "WORKBENCH";

interface DemoTabSpec {
  id: string;
  label: string;
  url: string;
  inputTitle: string;
  inputMeta: string;
  inputChip: string;
  inputChipActive?: boolean;
  actionLabel: string;
  statusBadge: string;
  statusTone: "emerald" | "red" | "amber";
  outputTitle: string;
  outputHeadline: string;
  outputPlain: string;
  footerCaption: string;
  icon: React.ReactNode;
}

const CITIZEN_TABS: DemoTabSpec[] = [
  {
    id: "receipt",
    label: "Receipt & PDF Check",
    url: "sakshyatrace.vercel.app/verify",
    inputTitle: "receipt_forged_45k.pdf",
    inputMeta: "PDF · 142 KB · Compared with bank_statement.csv",
    inputChip: "Amount Mismatch",
    inputChipActive: true,
    actionLabel: "Scanned locally",
    statusBadge: "Flagged",
    statusTone: "red",
    outputTitle: "PLAIN-ENGLISH RESULT",
    outputHeadline: "Receipt claims ₹45,000, bank shows ₹4,500",
    outputPlain:
      "This PDF was edited with a design tool and does not match the settled amount in your bank CSV. Check your official bank app before trusting it.",
    footerCaption:
      "Drop screenshots, PDFs, or bank CSVs — get a plain-English verdict without uploading files.",
    icon: <FileText className="h-3.5 w-3.5" />,
  },
  {
    id: "enf",
    label: "50 Hz Frequency (ENF)",
    url: "sakshyatrace.vercel.app/verify",
    inputTitle: "call_recording.mp4",
    inputMeta: "Video / Audio · 100 Hz & 200 Hz harmonics locked (21.4 dB)",
    inputChip: "India 50 Hz Grid",
    inputChipActive: true,
    actionLabel: "Grid matched",
    statusBadge: "Time Verified",
    statusTone: "emerald",
    outputTitle: "PLAIN-ENGLISH RESULT",
    outputHeadline: "Matches India 50 Hz grid · No cuts detected",
    outputPlain:
      "The tiny background power-line hum inside this clip matches a continuous recording. If a clip is cut or spliced, the frequency curve jumps sharply.",
    footerCaption:
      "Even when WhatsApp strips metadata, the 100/200 Hz power-grid hum helps verify continuity.",
    icon: <AudioLines className="h-3.5 w-3.5" />,
  },
  {
    id: "whisper",
    label: "Spoken PIN / OTP Scan",
    url: "sakshyatrace.vercel.app/verify",
    inputTitle: "scam_call.mp4",
    inputMeta: "Speech-to-text · faster-whisper · Self-hosted",
    inputChip: "PIN / OTP Check",
    inputChipActive: true,
    actionLabel: "Digits masked",
    statusBadge: "Alert",
    statusTone: "amber",
    outputTitle: "PLAIN-ENGLISH RESULT",
    outputHeadline: "Spoken PIN detected at 0:16 (masked ••••••)",
    outputPlain:
      "Someone said a 6-digit PIN out loud in this recording. All secret digits are automatically hidden with •••••• and deleted right after scanning.",
    footerCaption:
      "Opt-in Whisper speech scan finds spoken PIN, OTP, or CVV disclosures in audio & video.",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
  },
];

const WORKBENCH_TABS: DemoTabSpec[] = [
  {
    id: "triage",
    label: "Triage & Other Side",
    url: "sakshyatrace.vercel.app/workbench",
    inputTitle: "FND-001 · Receipt Amount Contradiction",
    inputMeta: "Confidence: HIGH · Linked to bank_statement.csv row #4",
    inputChip: "Decision Support",
    inputChipActive: true,
    actionLabel: "Officer review",
    statusBadge: "Needs Sign-Off",
    statusTone: "amber",
    outputTitle: "HOW TO USE IT",
    outputHeadline: "Compare Option A vs. The Other Side",
    outputPlain:
      "Every alert shows both the suspicious indicator and a benign alternative explanation before an officer confirms or rejects it into the SHA-256 chain.",
    footerCaption:
      "No black-box verdicts: AI acts strictly as decision support with lawful verification steps.",
    icon: <FileSearch className="h-3.5 w-3.5" />,
  },
  {
    id: "money",
    label: "Money Trail Tracer",
    url: "sakshyatrace.vercel.app/workbench",
    inputTitle: "Mule Account Hop Analysis",
    inputMeta: "FIFO · Pro-Rata · LIBR victim-rupee tracing",
    inputChip: "Lien Advisor",
    inputChipActive: true,
    actionLabel: "Range computed",
    statusBadge: "Ready",
    statusTone: "emerald",
    outputTitle: "PLAIN-ENGLISH RESULT",
    outputHeadline: "Recommended hold range calculated",
    outputPlain:
      "When victim funds mix with clean money in a mule account, the tracer computes a fair proportional freeze range so innocent funds are protected.",
    footerCaption:
      "Run FIFO, Pro-Rata, and LIBR tracing across multi-hop bank statements in one click.",
    icon: <Landmark className="h-3.5 w-3.5" />,
  },
  {
    id: "vault",
    label: "BSA §63(4) Hash Vault",
    url: "sakshyatrace.vercel.app/workbench",
    inputTitle: "CASE-SYN-001 · Read-Only Evidence Bundle",
    inputMeta: "SHA-256 locked · Hash-chained officer decisions",
    inputChip: "Tamper-Evident",
    inputChipActive: true,
    actionLabel: "Bundle exported",
    statusBadge: "Verified",
    statusTone: "emerald",
    outputTitle: "PLAIN-ENGLISH RESULT",
    outputHeadline: "Court-ready unsigned draft worksheet",
    outputPlain:
      "Exports every file hash, finding pointer, and officer sign-off into an offline-verifiable JSON bundle plus a printable BSA Sec. 63(4) Part-A draft.",
    footerCaption:
      "Verify exported bundles offline anytime using verify_bundle.py with zero cloud dependency.",
    icon: <Lock className="h-3.5 w-3.5" />,
  },
];

const BADGE_TONES = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  red: "border-red-200 bg-red-50 text-red-800",
  amber: "border-amber-200 bg-amber-50 text-amber-900",
} as const;

export function PageStageShowDemo({ mode }: { mode: DemoMode }) {
  const tabs = mode === "CITIZEN" ? CITIZEN_TABS : WORKBENCH_TABS;
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % tabs.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, [paused, tabs.length]);

  const current = tabs[activeIdx] ?? tabs[0];
  const kicker =
    mode === "CITIZEN"
      ? "CITIZEN WALKTHROUGH · INTERACTIVE PREVIEW"
      : "INVESTIGATOR WALKTHROUGH · INTERACTIVE PREVIEW";
  const heading =
    mode === "CITIZEN"
      ? "See How Quick Check & Plain-English Output Work"
      : "See How Case Triage, Money Trail & Hash Vault Work";

  return (
    <section
      aria-label={heading}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="mt-6 rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-5 sm:p-6"
    >
      {/* Top Row: Kicker + Title + Switchable Tabs */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1a3e6f]">
            {kicker}
          </div>
          <h2 className="mt-1 text-base font-bold tracking-tight text-[#0b0b0b] sm:text-lg">
            {heading}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Demo steps">
          {tabs.map((tab, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveIdx(idx);
                  setPaused(true);
                }}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[#0f172a] bg-[#0f172a] text-[#ffffff]"
                    : "border-[#cbd5e1] bg-[#f1f5f9] text-[#334155] hover:border-[#94a3b8] hover:text-[#0f172a]"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Browser Mockup Frame */}
      <div className="overflow-hidden rounded-lg border border-[#cbd5e1] bg-[#e9edf2] p-3 sm:p-5">
        <div className="mx-auto max-w-3xl overflow-hidden rounded-lg border border-[#cbd5e1] bg-[#ffffff] shadow-sm">
          {/* Mock browser chrome */}
          <div className="flex items-center gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#cbd5e1]" />
            </div>
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-md border border-[#e2e8f0] bg-[#ffffff] px-3 py-0.5 font-mono text-[10.5px] text-[#475569]">
              <Lock className="h-2.5 w-2.5 text-[#1a3e6f]" />
              {current.url}
            </div>
          </div>

          {/* Mock workspace body */}
          <div className="space-y-3 p-4 sm:p-5">
            {/* Step chips */}
            <div className="flex flex-wrap items-center gap-2">
              {tabs.map((tab, idx) => (
                <span
                  key={tab.id}
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                    idx === activeIdx
                      ? "bg-[#1a3e6f] text-[#ffffff]"
                      : "bg-[#f1f5f9] text-[#64748b]"
                  }`}
                >
                  {idx + 1}. {tab.label}
                </span>
              ))}
            </div>

            {/* Active simulated input row */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1a3e6f]/40 bg-[#f8fafc] p-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#e8eff7] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1a3e6f]">
                    {current.inputChip}
                  </span>
                  <span className="truncate text-xs text-[#475569]">{current.inputMeta}</span>
                </div>
                <div className="mt-1 truncate text-sm font-bold text-[#0b0b0b]">
                  {current.inputTitle}
                </div>
              </div>

              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#1a3e6f] px-3 py-1.5 text-xs font-semibold text-[#ffffff]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {current.actionLabel}
              </span>
            </div>

            {/* Floating plain-English output callout card */}
            <div className="ml-auto max-w-md rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-3.5 shadow-md">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#475569]">
                  {current.outputTitle}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    BADGE_TONES[current.statusTone]
                  }`}
                >
                  {current.statusBadge}
                </span>
              </div>
              <div className="mt-1.5 text-xs font-bold text-[#0b0b0b]">
                {current.outputHeadline}
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#334155]">
                {current.outputPlain}
              </p>
            </div>

            {/* Quiet skeleton rows to anchor spatial hierarchy */}
            <div className="space-y-2 pt-1 opacity-55" aria-hidden="true">
              <div className="h-2 w-2/3 rounded bg-[#e2e8f0]" />
              <div className="h-2 w-1/2 rounded bg-[#e2e8f0]" />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom caption */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
        <span>{current.footerCaption}</span>
        <span className="font-mono text-[10.5px] text-[#64748b]">
          Preview only · Drop a real file above to scan
        </span>
      </div>
    </section>
  );
}
