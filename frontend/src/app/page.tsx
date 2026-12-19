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
    <div className="min-h-[100dvh] bg-[#F6F7F9] text-slate-900">
      {/* Clean Top Bar: Logo + 2 Direct Actions */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1F497D]" strokeWidth={2} />
            <span className="text-base font-bold tracking-tight text-slate-950">SakshyaTrace</span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/verify"
              className="pressable inline-flex min-h-[38px] items-center rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Citizen Check
            </Link>
            <Link
              href="/workbench"
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#16375F]"
            >
              Police Workbench
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 sm:py-12">
        {/* Hero: Clear Plain-Language Choice + Visual */}
        <section className="grid grid-cols-1 items-center gap-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 lg:grid-cols-[1.08fr_1fr]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-4xl lg:leading-[1.15]">
              Triage digital evidence discrepancies with every alert linked to its raw source.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
              SakshyaTrace cross-checks receipts, chats, bank CSVs, and 50 Hz audio/video hum,
              separates post-intake SHA-256 integrity from origin verification, and prepares a BSA
              2023 Sec. 63(4) Schedule worksheet. Choose your workflow:
            </p>

            {/* Two Clear Role Cards (Eliminates 4-button confusion) */}
            <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Link
                href="/verify"
                className="group flex flex-col justify-between rounded-xl border-2 border-emerald-200 bg-emerald-50/50 p-4 transition-colors hover:border-emerald-400 hover:bg-emerald-50"
              >
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <Shield className="h-4 w-4 text-emerald-700" />
                    FOR CITIZENS &amp; VICTIMS
                  </div>
                  <div className="mt-1.5 text-base font-bold text-slate-950">
                    1930 Scam &amp; Video Check
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Private browser scan (nothing uploaded). Check fake UPI PDFs or video location
                    leaks, then print a 1930 complaint PDF.
                  </p>
                </div>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-900">
                  Start free check
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>

              <Link
                href="/workbench"
                className="group flex flex-col justify-between rounded-xl border-2 border-[#1F497D]/25 bg-blue-50/40 p-4 transition-colors hover:border-[#1F497D] hover:bg-blue-50/70"
              >
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F497D]">
                    <UserCheck className="h-4 w-4 text-[#1F497D]" />
                    FOR POLICE &amp; ANALYSTS
                  </div>
                  <div className="mt-1.5 text-base font-bold text-slate-950">
                    Investigator Workbench
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Inspect a full cyber-fraud case (chats, bank CSVs, call logs, 50 Hz audio) and
                    sign a BSA Sec. 63(4) certificate.
                  </p>
                </div>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#1F497D]">
                  Open case workbench
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </div>

            <div className="mt-4 flex items-center gap-4">
              <button
                type="button"
                onClick={openDemoVideo}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F497D] hover:underline"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Watch 61-second video explainer
              </button>
            </div>
          </div>

          {/* Right: 3D Audio Splice Visualization */}
          <div className="flex flex-col gap-2">
            <ForensicScene3D />
            <p className="text-center text-xs text-slate-500">
              Example: 50 Hz mains-hum discontinuity near 1m 31s — candidate splice or pause flagged
              for examiner corroboration.
            </p>
          </div>
        </section>

        {/* Simple 3-Step Strip */}
        <section className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-bold text-[#1F497D]">STEP 1 · DROP YOUR FILES</div>
            <h2 className="mt-1 text-sm font-bold text-slate-950">
              Receipts, chats, bank CSV, audio or video
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Every file gets a tamper-proof SHA-256 fingerprint immediately without altering the
              original.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-bold text-[#1F497D]">STEP 2 · SEE CLEAR PROOF</div>
            <h2 className="mt-1 text-sm font-bold text-slate-950">
              Exact mismatches, never black-box guesses
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Highlights Canva-edited PDFs, wrong UPI amounts, and audio/video cuts — and admits
              when noisy audio is inconclusive.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-bold text-[#1F497D]">STEP 3 · PREPARE BSA SEC. 63(4) DRAFT</div>
            <h2 className="mt-1 text-sm font-bold text-slate-950">
              Prescribed Part A &amp; Part B Schedule worksheet
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Pre-fills SHA-256 digests and device/custody fields for execution and signature by the
              device custodian (Part A) and certifying expert (Part B).
            </p>
          </div>
        </section>

        {/* Quiet 4-number proof row */}
        <section className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4">
          <div>
            <div className="text-xl font-bold text-slate-950">100%</div>
            <div className="text-xs text-slate-600">Linked to raw source files</div>
          </div>
          <div>
            <div className="text-xl font-bold text-teal-800">r = 0.9489</div>
            <div className="text-xs text-slate-600">Real ENF-WHU audio match</div>
          </div>
          <div>
            <div className="text-xl font-bold text-slate-950">0 False Alarms</div>
            <div className="text-xs text-slate-600">Safe on WhatsApp images &amp; noise</div>
          </div>
          <div>
            <div className="text-xl font-bold text-slate-950">&lt; 0.5 sec</div>
            <div className="text-xs text-slate-600">Runs offline on standard laptop</div>
          </div>
        </section>
      </main>

      {/* Video Modal */}
      <dialog
        ref={videoDialogRef}
        aria-labelledby="demo-video-title"
        onClose={() => videoElRef.current?.pause()}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDemoVideo();
        }}
        className="m-auto w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-slate-200 pb-2.5">
          <h2 id="demo-video-title" className="text-sm font-bold text-slate-900">
            SakshyaTrace 61-Second Walkthrough
          </h2>
          <button
            type="button"
            onClick={closeDemoVideo}
            aria-label="Close demo video"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-hidden rounded-lg bg-slate-950">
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
