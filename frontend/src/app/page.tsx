"use client";

import React, { useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import {
  ArrowRight,
  AudioLines,
  FileSearch,
  Lock,
  Play,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import { SakshyaStageShow } from "@/components/SakshyaStageShow";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const ForensicScene3D = dynamic(() => import("@/components/ForensicScene3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[340px] w-full items-center justify-center rounded-md border border-slate-300 bg-[#FAFAF8] font-mono text-xs text-slate-500 sm:h-[420px]">
      INITIALIZING 3D SCANNER…
    </div>
  ),
});

const BOUNDARY_SPECS = [
  {
    label: "INPUT",
    value: "Read-only SHA-256 copies (CSV, TXT, PDF, JPG, WAV)",
  },
  {
    label: "DETECTION",
    value: "Amount mismatches, Canva PDF edits, 50 Hz audio splices",
  },
  {
    label: "APPROVAL",
    value: "Investigator confirms or dismisses into hash-chained log",
  },
];

const STEPS = [
  {
    num: "01",
    title: "Hash and isolate copies",
    body: "Every CSV, chat text, PDF, image, and WAV recording gets a SHA-256 fingerprint on intake. Originals stay untouched.",
  },
  {
    num: "02",
    title: "Align timezones & 50 Hz audio",
    body: "Parsers normalize UTC and IST clocks, inspect PDF font layers, and extract 50/100/150 Hz mains hum from audio.",
  },
  {
    num: "03",
    title: "Flag contradictions with limits",
    body: "Surface amount mismatches, chat silence gaps, and audio cuts while marking missing timezones or noisy audio inconclusive.",
  },
  {
    num: "04",
    title: "Verify and export dossier",
    body: "Inspect exact raw rows or play audio clips, record your decision, and export a hash-chained BSA 2023 Sec. 63 JSON report.",
  },
];

const CAPABILITIES = [
  {
    icon: <Scale className="h-5 w-5 text-[#1F497D]" strokeWidth={1.75} />,
    title: "Cross-source contradictions",
    body: "Finds conflicting transaction claims across UTC bank CSVs, telecom call logs, and Hinglish WhatsApp exports (such as ₹45,000 claimed vs. ₹4,500 debited on the same UTR).",
  },
  {
    icon: <FileSearch className="h-5 w-5 text-[#1F497D]" strokeWidth={1.75} />,
    title: "PDF edits vs. benign screenshots",
    body: "Catches Canva or editor metadata, late modification dates, and font overlays on forged receipts while treating WhatsApp EXIF stripping as harmless.",
  },
  {
    icon: <AudioLines className="h-5 w-5 text-teal-700" strokeWidth={1.75} />,
    title: "50 Hz ENF audio witness",
    body: "Recovers hidden recording timestamps from power-grid hum and pinpoints exact audio splice cuts, suppressing guesses on noisy outdoor clips.",
  },
  {
    icon: <Lock className="h-5 w-5 text-[#1F497D]" strokeWidth={1.75} />,
    title: "BSA 2023 Sec. 63 audit trail",
    body: "Rejects ungrounded findings lacking a vault pointer and writes every human confirm or false-alarm action to an append-only SHA-256 chain.",
  },
];

export default function HomePage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoDialogRef = useRef<HTMLDialogElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);

  const openDemoVideo = () => {
    videoDialogRef.current?.showModal();
  };

  const closeDemoVideo = () => {
    videoElRef.current?.pause();
    videoDialogRef.current?.close();
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".proof-item", {
          y: 12,
          autoAlpha: 0,
          duration: 0.4,
          stagger: { amount: 0.14, ease: "power2.out" },
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: "#proof",
            start: "top 90%",
            once: true,
          },
        });

        gsap.from(".step-card", {
          y: 14,
          autoAlpha: 0,
          duration: 0.42,
          stagger: { amount: 0.16, ease: "power2.out" },
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: "#how-it-works",
            start: "top 88%",
            once: true,
          },
        });

        gsap.from(".cap-card", {
          y: 14,
          autoAlpha: 0,
          duration: 0.42,
          stagger: { amount: 0.15, ease: "power2.out" },
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: "#capabilities",
            start: "top 88%",
            once: true,
          },
        });
      });
    },
    { scope: containerRef }
  );

  return (
    <div ref={containerRef} className="min-h-[100dvh] bg-white text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#1F497D] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      {/* Frosted Sticky Header */}
      <header className="surface-glass sticky top-0 z-30">
        <div className="mx-auto flex min-h-14 max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-2 lg:px-6">
          <Link href="/" className="pressable inline-flex items-center gap-2 text-slate-900">
            <ShieldCheck className="h-5 w-5 text-[#1F497D]" strokeWidth={2} />
            <span className="text-base font-bold tracking-tight">SakshyaTrace</span>
          </Link>

          <nav aria-label="Page sections" className="hidden items-center gap-6 md:flex">
            <a href="#proof" className="text-xs font-medium text-slate-600 transition-colors hover:text-slate-900">
              Measured proof
            </a>
            <a
              href="#live-demo"
              className="text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              Interactive demo
            </a>
            <a
              href="#how-it-works"
              className="text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              How it works
            </a>
            <a
              href="#capabilities"
              className="text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
            >
              What it checks
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/verify"
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Citizen 1930 Check
            </Link>
            <Link
              href="/workbench"
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#1F497D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#16375F]"
            >
              Police Workbench
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content">
        {/* Framed Technical Paper Hero with CSS Off-Main-Thread Wave Choreography */}
        <section
          aria-label="Hero"
          className="border-b border-slate-200 px-3 py-5 sm:px-6 sm:py-8"
          style={{
            backgroundColor: "#F2F4F7",
            backgroundImage:
              "repeating-linear-gradient(-45deg, rgba(15,23,42,0.03) 0px, rgba(15,23,42,0.03) 1px, transparent 1px, transparent 10px)",
          }}
        >
          <div className="relative mx-auto max-w-[1280px] rounded-md border border-slate-300 bg-[#FAFAF8]">
            {/* Top Instrument Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 font-mono text-[11px] text-slate-600 sm:px-6">
              <span className="font-semibold text-[#1F497D]">
                SAKSHYATRACE // DIGITAL EVIDENCE TRIAGE
              </span>
              <span className="hidden sm:inline">
                OFFLINE CPU · BSA 2023 SEC. 63 · ZERO CLOUD UPLOAD
              </span>
            </div>

            {/* 2-Column Hairline Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-[1.02fr_1fr]">
              {/* Left: System Boundary & Primary Action (Role-Casted Wave) */}
              <div className="flex flex-col justify-between border-b border-slate-200 p-5 sm:p-8 lg:border-r lg:border-b-0">
                <div>
                  <span
                    className="hero-wave inline-block rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700"
                    style={{ "--delay": "0ms", "--y": "0px", "--dur": "280ms" } as React.CSSProperties}
                  >
                    00 // SYSTEM BOUNDARY
                  </span>
                  <h1
                    className="hero-wave mt-3.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:leading-[1.12]"
                    style={{ "--delay": "0ms", "--y": "12px", "--dur": "500ms" } as React.CSSProperties}
                  >
                    Verify digital evidence faster. Keep every finding linked to its source.
                  </h1>
                  <p
                    className="hero-wave mt-3.5 max-w-xl text-sm leading-relaxed text-slate-600"
                    style={{ "--delay": "90ms", "--y": "8px", "--dur": "420ms" } as React.CSSProperties}
                  >
                    Aligns bank CSVs, telecom CDRs, Hinglish chats, PDF receipts, and audio on a
                    local laptop. Flags contradictions, receipt edits, and 50 Hz audio splices
                    while leaving every approval to the investigator.
                  </p>

                  {/* Operational Boundary Spec Rows */}
                  <dl
                    className="hero-wave mt-5 divide-y divide-slate-200 border-y border-slate-200 bg-white/70"
                    style={{ "--delay": "90ms", "--y": "8px", "--dur": "420ms" } as React.CSSProperties}
                  >
                    {BOUNDARY_SPECS.map((row) => (
                      <div
                        key={row.label}
                        className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[96px_1fr] sm:items-baseline sm:gap-3"
                      >
                        <dt className="font-mono text-[10.5px] font-bold text-[#1F497D]">
                          {row.label}
                        </dt>
                        <dd className="text-xs text-slate-700">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div
                  className="hero-wave mt-6 flex flex-wrap items-center gap-3"
                  style={{ "--delay": "150ms", "--y": "6px", "--dur": "380ms" } as React.CSSProperties}
                >
                  <Link
                    href="/workbench"
                    className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#1F497D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#16375F]"
                  >
                    Police / FSL Workbench
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/verify"
                    className="pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-emerald-700/40 bg-emerald-50/70 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-100/70"
                  >
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    Citizen 1930 Scam &amp; Video Check
                  </Link>
                  <a
                    href="#live-demo"
                    className="pressable inline-flex min-h-[44px] items-center rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    Interactive demo
                  </a>
                  <button
                    type="button"
                    onClick={openDemoVideo}
                    className="pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#1F497D] hover:bg-slate-50"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Watch 61s 3D demo
                  </button>
                </div>

                {/* Materialized 1080p HyperFrames Launch Video Modal */}
                <dialog
                  ref={videoDialogRef}
                  aria-labelledby="demo-video-title"
                  onClose={() => videoElRef.current?.pause()}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) closeDemoVideo();
                  }}
                  className="dialog-material m-auto w-full max-w-4xl rounded-xl border border-slate-200 bg-white/95 p-4 text-slate-900 shadow-2xl backdrop-blur-md"
                >
                  <div className="mb-3 flex items-center justify-between gap-4 border-b border-slate-200 pb-2.5">
                    <div>
                      <h2 id="demo-video-title" className="text-sm font-bold text-slate-900">
                        SakshyaTrace 61-Second 3D + Voice Walkthrough (1080p)
                      </h2>
                      <p className="text-xs text-slate-600">
                        Vault intake, ₹45k vs ₹4.5k receipt cross-check, real 100 Hz ENF splice detection, and BSA Sec. 63 sign-off.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeDemoVideo}
                      aria-label="Close demo video"
                      className="pressable inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                    <video
                      ref={videoElRef}
                      controls
                      playsInline
                      preload="metadata"
                      src="/sakshyatrace-demo.mp4"
                      className="aspect-video w-full"
                    />
                  </div>
                </dialog>
              </div>

              {/* Right: Lead 3D Forensic Instrument */}
              <div
                className="hero-wave flex items-center bg-[#F6F7F9] p-3.5 sm:p-5"
                style={{ "--delay": "40ms", "--y": "10px", "--dur": "480ms" } as React.CSSProperties}
              >
                <ForensicScene3D />
              </div>
            </div>
          </div>
        </section>

        {/* Measured Proof Strip */}
        <section id="proof" className="border-b border-slate-200 bg-slate-50">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-6 px-4 py-8 sm:grid-cols-2 lg:grid-cols-4 lg:px-6">
            <div className="proof-item">
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">100%</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Findings backed by SHA-256 vault hashes and exact row, line, or audio second
              </p>
            </div>
            <div className="proof-item">
              <div className="font-mono text-2xl font-bold text-teal-800 tabular-nums">r = 0.9489</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Real ENF-WHU-Dataset timestamp match (100 Hz harmonic, 0s offset error)
              </p>
            </div>
            <div className="proof-item">
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">0 FP</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                False tamper alerts on WhatsApp re-encoded images and noisy H0 outdoor audio
              </p>
            </div>
            <div className="proof-item">
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">410 ms</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Offline end-to-end analysis across 8 case files on standard laptop CPU
              </p>
            </div>
          </div>
        </section>

        {/* Interactive StageShow Walkthrough */}
        <section id="live-demo" className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-[1280px] px-4 py-10 sm:py-12 lg:px-6">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="font-mono text-[11px] font-semibold text-[#1F497D]">
                  01 // LIVE PRODUCT WALKTHROUGH
                </span>
                <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  Watch an investigator triage CASE-SYN-001 in four steps
                </h2>
              </div>
              <p className="text-xs text-slate-600">
                Pause or jump to any step to inspect the real workbench workflow.
              </p>
            </div>
            <SakshyaStageShow />
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="mx-auto max-w-[1280px] px-4 py-12 sm:py-16 lg:px-6">
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              How SakshyaTrace works from intake to verification
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Built for cybercrime investigators who need fast cross-checks without trusting black-box guesses.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => (
              <div
                key={step.num}
                className="step-card flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5"
              >
                <span className="font-mono text-xs font-bold text-[#1F497D]">{step.num}</span>
                <h3 className="text-sm font-bold text-slate-900">{step.title}</h3>
                <p className="text-xs leading-relaxed text-slate-600">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="border-t border-slate-200 bg-slate-50">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:py-16 lg:px-6">
            <div className="max-w-2xl">
              <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                What it checks and why it avoids false alarms
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Combines deterministic parsing with 50 Hz electrical grid forensics and explicit uncertainty tags.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
              {CAPABILITIES.map((cap) => (
                <div
                  key={cap.title}
                  className="cap-card flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="mt-0.5 shrink-0">{cap.icon}</div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{cap.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{cap.body}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Bottom Launch Banner */}
            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Inspect the live CASE-SYN-001 bundle
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Review real ENF-WHU spliced audio, compare conflicting ₹45,000 vs. ₹4,500 records, and export a signed JSON dossier.
                </p>
              </div>
              <Link
                href="/workbench"
                className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1F497D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#16375F]"
              >
                Launch Workbench
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 lg:px-6">
          <span>SakshyaTrace · Surakshit Bharat Innovation Challenge Prototype</span>
          <span>Audio tests: ENF-WHU-Dataset (MIT) · Financial/chat records: zero-PII synthetic CASE-SYN-001</span>
        </div>
      </footer>
    </div>
  );
}
