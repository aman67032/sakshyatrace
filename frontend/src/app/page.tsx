"use client";

import React, { useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight, Play, Shield, ShieldCheck, UserCheck, X } from "lucide-react";

const ForensicScene3D = dynamic(() => import("@/components/ForensicScene3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[320px] w-full items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-mono text-xs text-slate-500 sm:h-[380px]">
      Loading 3D audio scan…
    </div>
  ),
});

export default function HomePage() {
  const videoDialogRef = useRef<HTMLDialogElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);

  const openDemoVideo = () => videoDialogRef.current?.showModal();
  const closeDemoVideo = () => {
    videoElRef.current?.pause();
    videoDialogRef.current?.close();
  };

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
      {/* Crisp Instrument Header */}
      <header className="surface-chrome">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="inline-flex items-center gap-2 text-ink">
            <ShieldCheck className="h-5 w-5 text-accent" strokeWidth={2} />
            <span className="text-[15px] font-semibold tracking-tight">SakshyaTrace</span>
          </Link>

          <nav aria-label="Primary actions" className="flex items-center gap-2">
            <Link
              href="/verify"
              className="pressable inline-flex min-h-[40px] items-center rounded-md border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
            >
              Citizen Check
            </Link>
            <Link
              href="/workbench"
              className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover"
            >
              Police Workbench
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-4 sm:px-6">
        {/* Hero: Open Asymmetric Split directly on surface band */}
        <section className="grid grid-cols-1 items-center gap-10 border-b border-line py-10 sm:py-14 lg:grid-cols-[1.08fr_1fr] lg:gap-12">
          <div>
            <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-ink sm:text-[40px]">
              Triage digital evidence discrepancies with every alert linked to its raw source.
            </h1>
            <p className="mt-4 max-w-[58ch] text-[15px] leading-relaxed text-ink-secondary">
              Cross-checks receipts, chats, bank CSVs, and 50 Hz audio/video mains hum. Separates
              post-intake SHA-256 byte integrity from origin verification, and prepares a prescribed
              BSA 2023 Sec. 63(4) Schedule worksheet.
            </p>

            {/* Primary vs Secondary Role Pathways */}
            <div className="mt-8 divide-y divide-line overflow-hidden rounded-lg border border-line-strong bg-surface sm:grid sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <Link
                href="/verify"
                className="group flex flex-col justify-between p-5 transition-colors hover:bg-subtle"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                    <Shield className="h-4 w-4 text-emerald-700" strokeWidth={1.75} />
                    Citizens &amp; victims
                  </div>
                  <div className="mt-2 text-[15px] font-semibold text-ink">
                    1930 Scam &amp; Video Check
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                    Runs locally in your browser with zero uploads. Check UPI receipts or video
                    location leaks, then print a 1930 worksheet.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                  Start local check
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>

              <Link
                href="/workbench"
                className="group flex flex-col justify-between bg-accent-soft/45 p-5 transition-colors hover:bg-accent-soft/80"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-accent">
                    <UserCheck className="h-4 w-4 text-accent" strokeWidth={1.75} />
                    Police &amp; analysts
                  </div>
                  <div className="mt-2 text-[15px] font-semibold text-ink">
                    Investigator Workbench
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                    Inspect a full cyber-fraud case (chats, bank CSVs, call logs, 50 Hz audio) and
                    log decisions in a SHA-256 chain.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                  Open case workbench
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </div>

            <div className="mt-4 flex items-center gap-4">
              <button
                type="button"
                onClick={openDemoVideo}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded text-xs font-medium text-accent hover:underline"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Watch 61-second walkthrough
              </button>
            </div>
          </div>

          {/* Right: Live 3D Audio Splice Instrument */}
          <div className="flex flex-col gap-2">
            <ForensicScene3D />
            <p className="font-mono text-[11px] leading-relaxed text-ink-muted">
              Fig. 1 — 50 Hz mains-hum discontinuity near 91.0 s (ENF-WHU reference); flagged as a
              candidate splice or pause for examiner corroboration.
            </p>
          </div>
        </section>

        {/* Ordered Forensic Pipeline (Hairline ledger, not uniform card grid) */}
        <section className="border-b border-line py-10" aria-labelledby="pipeline-heading">
          <h2 id="pipeline-heading" className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
            Verification workflow
          </h2>
          <ol className="mt-5 grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
            <li className="border-t border-line-strong pt-4">
              <span className="font-mono text-xs text-ink-muted tabular-nums">01</span>
              <h3 className="mt-2 text-sm font-semibold text-ink">
                Isolate and hash source files
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                Drop receipts, WhatsApp exports, bank CSVs, call logs, audio, or video. Each file
                receives a read-only SHA-256 digest without altering the original bytes.
              </p>
            </li>
            <li className="border-t border-line-strong pt-4">
              <span className="font-mono text-xs text-ink-muted tabular-nums">02</span>
              <h3 className="mt-2 text-sm font-semibold text-ink">
                Link contradictions to exact lines
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                Flags edited PDFs, mismatched UTR amounts, and 50 Hz audio discontinuities while
                marking low-SNR outdoor audio inconclusive instead of guessing.
              </p>
            </li>
            <li className="border-t border-line-strong pt-4">
              <span className="font-mono text-xs text-ink-muted tabular-nums">03</span>
              <h3 className="mt-2 text-sm font-semibold text-ink">
                Prepare BSA Sec. 63(4) Schedule
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                Pre-fills SHA-256 digests and device custody fields for review and signature by the
                device custodian (Part A) and certifying expert (Part B).
              </p>
            </li>
          </ol>
        </section>

        {/* Measured Reference Table Row */}
        <section className="py-8" aria-label="Measured benchmark results">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Measured reference run
            </h2>
            <span className="font-mono text-[11px] text-ink-muted">
              CASE-SYN-001 (8 files, 37 events) · ENF-WHU-Dataset
            </span>
          </div>
          <dl className="grid grid-cols-2 divide-y divide-line border-y border-line sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="py-4 pr-4 sm:px-4 sm:first:pl-0">
              <dt className="text-[11px] text-ink-muted">Source linkage</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-ink tabular-nums">8 / 8</dd>
              <dd className="mt-0.5 text-[11px] text-ink-secondary">100% findings cited to raw bytes</dd>
            </div>
            <div className="py-4 pl-4 sm:px-4">
              <dt className="text-[11px] text-ink-muted">100 Hz ENF match</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-[#0E6B7E] tabular-nums">r = 0.9489</dd>
              <dd className="mt-0.5 text-[11px] text-ink-secondary">H1/003.wav vs H1_ref/003_ref.wav</dd>
            </div>
            <div className="py-4 pr-4 sm:px-4">
              <dt className="text-[11px] text-ink-muted">Control false positives</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-ink tabular-nums">0 / 2</dd>
              <dd className="mt-0.5 text-[11px] text-ink-secondary">WhatsApp image &amp; 4.2 dB noise</dd>
            </div>
            <div className="py-4 pl-4 sm:px-4 sm:last:pr-0">
              <dt className="text-[11px] text-ink-muted">Local CPU latency</dt>
              <dd className="mt-1 font-mono text-xl font-semibold text-ink tabular-nums">410 ms</dd>
              <dd className="mt-0.5 text-[11px] text-ink-secondary">Offline ingest &amp; correlation</dd>
            </div>
          </dl>
        </section>
      </main>

      <footer className="mt-4 border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-ink-muted sm:px-6">
          <span>SakshyaTrace · Digital Evidence &amp; 50 Hz ENF Verification Workbench</span>
          <span>Surakshit Bharat Innovation Challenge Prototype</span>
        </div>
      </footer>

      {/* Video Modal */}
      <dialog
        ref={videoDialogRef}
        aria-labelledby="demo-video-title"
        onClose={() => videoElRef.current?.pause()}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDemoVideo();
        }}
        className="dialog-material m-auto w-full max-w-4xl rounded-lg border border-line-strong bg-surface p-4 text-ink shadow-xl"
      >
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-line pb-2.5">
          <h2 id="demo-video-title" className="text-sm font-semibold text-ink">
            SakshyaTrace 61-Second Walkthrough
          </h2>
          <button
            type="button"
            onClick={closeDemoVideo}
            aria-label="Close demo video"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-ink-secondary hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-hidden rounded-md bg-slate-950">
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
  );
}
