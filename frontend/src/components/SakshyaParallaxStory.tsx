"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Play, Shield, UserCheck, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

interface SceneDef {
  id: string;
  image: string;
  alt: string;
  align: "cover" | "left" | "right" | "center";
  headline: string;
  body: string;
  detail?: string;
}

const SCENES: SceneDef[] = [
  {
    id: "cover",
    image: "/parallax/scene-1-cover.jpg",
    alt: "Dimly lit digital forensics examination room at dusk with brushed-steel desk and glass windows",
    align: "cover",
    headline: "SAKSHYATRACE",
    body: "Digital evidence triage with every alert linked to its raw source.",
  },
  {
    id: "receipt",
    image: "/parallax/scene-2-receipt.jpg",
    alt: "Dark slate evidence table showing a printed bank ledger sheet, paper payment receipt, and brass calipers",
    align: "left",
    headline: "Receipts lie. Ledgers do not.",
    body: "When a chat claims Rs 45,000 and the bank CSV records Rs 4,500 on the same UTR, SakshyaTrace flags the exact row and PDF metadata edit signature side by side.",
    detail: "8 / 8 source linkage across CASE-SYN-001",
  },
  {
    id: "vault",
    image: "/parallax/scene-3-vault.jpg",
    alt: "Symmetrical corridor inside an archival evidence vault with matte dark-steel lockers",
    align: "right",
    headline: "Locked bytes. Clear chain.",
    body: "Every receipt, WhatsApp export, bank CSV, call log, audio clip, and video receives a read-only SHA-256 fingerprint on intake. Post-intake integrity stays separated from origin verification.",
    detail: "Append-only SHA-256 review decision chain",
  },
  {
    id: "enf",
    image: "/parallax/scene-4-enf.jpg",
    alt: "High-voltage electrical transmission towers against a deep twilight teal sky",
    align: "center",
    headline: "Hidden time in the hum of the grid.",
    body: "When metadata is stripped from an indoor recording, 50, 100, and 150 Hz Electric Network Frequency analysis aligns the audio against a reference grid log and flags candidate splice jumps.",
    detail: "ENF-WHU H1/003.wav: r = 0.9489, discontinuity at 91.0 s",
  },
  {
    id: "finale",
    image: "/parallax/scene-5-finale.jpg",
    alt: "Dignified judicial study desk at twilight with a linen-bound dossier and fountain pen",
    align: "center",
    headline: "Ready for review under BSA Sec. 63(4).",
    body: "Pre-fills SHA-256 digests and device custody fields into a Part A and Part B Schedule worksheet, or runs completely locally in your browser for a 1930 citizen scam check.",
  },
];

export function SakshyaParallaxStory() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoDialogRef = useRef<HTMLDialogElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const [scrollY, setScrollY] = useState(0);
  const [vh, setVh] = useState(900);
  const [showChrome, setShowChrome] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onMq);

    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      const h = window.innerHeight || 900;
      setScrollY(y);
      setVh(h);
      setShowChrome(y > Math.max(48, h * 0.08));
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (mq.matches) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      setPointer({ x: nx, y: ny });
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      mq.removeEventListener("change", onMq);
    };
  }, []);

  const openDemoVideo = () => videoDialogRef.current?.showModal();
  const closeDemoVideo = () => {
    videoElRef.current?.pause();
    videoDialogRef.current?.close();
  };

  return (
    <div ref={containerRef} className="relative bg-[#0b1220] text-[#e8edf5]">
      {/* Bar-free corner chrome: hidden at p = 0, revealed cleanly on scroll */}
      <header
        aria-hidden={!showChrome}
        className={`fixed inset-x-0 top-0 z-40 flex items-center justify-between px-5 py-4 transition-opacity duration-300 sm:px-8 ${
          showChrome
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none invisible opacity-0"
        }`}
      >
        <a
          href="#cover"
          tabIndex={showChrome ? 0 : -1}
          className="inline-flex items-center gap-2 rounded-md bg-[#0b1220]/80 px-3 py-1.5 text-[#f1f5f9] backdrop-blur-sm"
        >
          <BrandLogo className="h-5 w-5" tone="light" />
          <span className="text-sm font-semibold tracking-tight">SakshyaTrace</span>
        </a>

        <nav
          aria-label="Primary actions"
          className="flex items-center gap-2"
        >
          <Link
            href="/verify"
            tabIndex={showChrome ? 0 : -1}
            className="pressable inline-flex min-h-[38px] items-center rounded-md border border-[#e2e8f0]/25 bg-[#0b1220]/75 px-3.5 text-xs font-medium text-[#f1f5f9] backdrop-blur-sm hover:bg-[#1a263a]"
          >
            Citizen Check
          </Link>
          <Link
            href="/workbench"
            tabIndex={showChrome ? 0 : -1}
            className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#1a3e6f] px-3.5 text-xs font-medium text-[#f8fafc] hover:bg-[#23508e]"
          >
            Police Workbench
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </nav>
      </header>

      {/* Five full-bleed multi-plane 2.5D parallax scenes */}
      {SCENES.map((scene, idx) => {
        const sceneTop = idx * vh;
        const progress = (scrollY - sceneTop) / Math.max(1, vh);
        const clamped = Math.max(-1, Math.min(1, progress));

        // Subtle compositor-only multi-plane drift + opposing pointer parallax
        const bgShift = reducedMotion ? 0 : clamped * -42;
        const bgScale = reducedMotion ? 1.02 : 1.08 + Math.abs(clamped) * 0.03;
        const pxBg = reducedMotion ? 0 : pointer.x * -10;
        const pyBg = reducedMotion ? 0 : pointer.y * -6;
        const pxMid = reducedMotion ? 0 : pointer.x * 8;
        const pxNear = reducedMotion ? 0 : pointer.x * 20;
        const midShift = reducedMotion ? 0 : clamped * -78;
        const nearShift = reducedMotion ? 0 : clamped * -128;
        const titleOpacity =
          scene.align === "cover"
            ? reducedMotion
              ? 1
              : Math.max(0, 1 - Math.max(0, progress) * 1.45)
            : 1;

        return (
          <section
            key={scene.id}
            id={scene.id}
            className="relative flex min-h-[100dvh] w-full items-center overflow-hidden border-b border-[#1e293b]/50"
          >
            {/* z-scene: background photographic plate */}
            <div
              className="pointer-events-none absolute inset-0 z-0 will-change-transform"
              style={{
                transform: `translate3d(${pxBg.toFixed(1)}px, ${(bgShift + pyBg).toFixed(1)}px, 0) scale(${bgScale.toFixed(3)})`,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={scene.image}
                alt={scene.alt}
                className="h-full w-full object-cover object-center"
              />
            </div>

            {/* z-mid architectural calibration layer for depth parallax */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 opacity-30 will-change-transform"
              style={{
                transform: `translate3d(${pxMid.toFixed(1)}px, ${(midShift * 0.45).toFixed(1)}px, 0)`,
              }}
            >
              <div className="mx-auto h-full max-w-[1280px] border-x border-[#94a3b8]/20" />
            </div>

            {/* Subtle optical contrast scrim tailored to each copy pocket */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-10 ${
                scene.align === "left"
                  ? "bg-gradient-to-r from-[#09101d]/90 via-[#09101d]/62 to-[#09101d]/10"
                  : scene.align === "right"
                    ? "bg-gradient-to-l from-[#09101d]/92 via-[#09101d]/60 to-[#09101d]/10"
                    : "bg-gradient-to-b from-[#09101d]/62 via-[#09101d]/40 to-[#09101d]/88"
              }`}
            />

            {/* z-mid: monumental Z-sandwiched cover title OR scene narrative pocket */}
            <div
              className="relative z-20 mx-auto w-full max-w-[1280px] px-6 py-20 will-change-transform sm:px-10"
              style={{
                transform: `translate3d(0, ${midShift.toFixed(1)}px, 0)`,
                opacity: titleOpacity,
              }}
            >
              {scene.align === "cover" ? (
                <div className="flex flex-col items-center text-center">
                  <BrandLogo className="mb-5 h-12 w-12" tone="light" />
                  <h1 className="select-none text-[clamp(2.6rem,min(9.5vw,14dvh),8.5rem)] font-semibold leading-[0.94] tracking-[-0.04em] text-[#f1f5f9]">
                    {scene.headline}
                  </h1>
                  <p className="mt-5 max-w-[58ch] text-base leading-relaxed text-[#dbe4f0] sm:text-lg">
                    Offline-first digital forensics triage for cybercrime cases. Cross-checks UPI
                    receipts, WhatsApp chats, bank CSVs, and 50 Hz audio/video hum, with every alert
                    linked to its raw SHA-256 source and a BSA 2023 Sec. 63(4) Schedule worksheet.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                    <Link
                      href="/verify"
                      className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#e2e8f0]/35 bg-[#0b1220]/80 px-5 text-sm font-medium text-[#f1f5f9] hover:bg-[#162338]"
                    >
                      <Shield className="h-4 w-4 text-[#6ee7b7]" />
                      1930 Citizen Check (0 uploads)
                    </Link>
                    <Link
                      href="/workbench"
                      className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#1a3e6f] px-5 text-sm font-medium text-[#f8fafc] hover:bg-[#23508e]"
                    >
                      <UserCheck className="h-4 w-4" />
                      Investigator Workbench
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>

                  {/* Grounded Hero Evidence Specification Strip */}
                  <dl className="mt-10 grid w-full max-w-[920px] grid-cols-2 divide-y divide-[#94a3b8]/20 border-y border-[#94a3b8]/25 bg-[#09101d]/65 backdrop-blur-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="px-4 py-3.5 text-left">
                      <dt className="text-[11px] text-[#94a3b8]">Source linkage</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-[#f1f5f9] tabular-nums">
                        8 / 8 (100%)
                      </dd>
                    </div>
                    <div className="px-4 py-3.5 text-left">
                      <dt className="text-[11px] text-[#94a3b8]">ENF-WHU 100 Hz match</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-[#5eead4] tabular-nums">
                        r = 0.9489
                      </dd>
                    </div>
                    <div className="px-4 py-3.5 text-left">
                      <dt className="text-[11px] text-[#94a3b8]">Control false positives</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-[#f1f5f9] tabular-nums">
                        0 / 2 controls
                      </dd>
                    </div>
                    <div className="px-4 py-3.5 text-left">
                      <dt className="text-[11px] text-[#94a3b8]">Offline CPU latency</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-[#f1f5f9] tabular-nums">
                        410 ms
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div
                  className={`max-w-[560px] ${
                    scene.align === "right"
                      ? "ml-auto text-left"
                      : scene.align === "center"
                        ? "mx-auto text-center"
                        : "text-left"
                  }`}
                >
                  <h2 className="text-[clamp(2rem,4.5vw,3.5rem)] font-semibold leading-[1.08] tracking-[-0.025em] text-[#f1f5f9]">
                    {scene.headline}
                  </h2>
                  <p className="mt-4 text-[15px] leading-relaxed text-[#d3dde9] sm:text-base">
                    {scene.body}
                  </p>
                  {scene.detail && (
                    <p className="mt-5 font-mono text-xs text-[#93c5fd] tabular-nums">
                      {scene.detail}
                    </p>
                  )}

                  {/* Subtle ENF waveform graphic on Scene 4 */}
                  {scene.id === "enf" && (
                    <div className="mt-7 overflow-hidden rounded-md border border-[#94a3b8]/25 bg-[#08121e]/60 p-3">
                      <svg
                        viewBox="0 0 560 72"
                        className="h-16 w-full"
                        role="img"
                        aria-label="50 Hz ENF frequency trace with splice discontinuity"
                      >
                        <path
                          d="M10,44 C60,24 110,56 160,36 C210,18 245,48 272,42"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="2.5"
                        />
                        <line
                          x1="280"
                          y1="8"
                          x2="280"
                          y2="64"
                          stroke="#f87171"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                        />
                        <path
                          d="M288,22 C340,48 390,18 445,38 C495,54 525,28 550,30"
                          fill="none"
                          stroke="#f87171"
                          strokeWidth="2.5"
                        />
                        <text
                          x="288"
                          y="14"
                          fontSize="10"
                          fill="#fca5a5"
                          className="font-mono"
                        >
                          91.0 s jump
                        </text>
                      </svg>
                    </div>
                  )}

                  {/* Finale primary actions */}
                  {scene.id === "finale" && (
                    <div className="mt-8 flex flex-col items-center gap-4">
                      <div className="flex flex-wrap items-center justify-center gap-3">
                        <Link
                          href="/verify"
                          className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#e2e8f0]/35 bg-[#0b1220]/75 px-5 text-sm font-medium text-[#f1f5f9] hover:bg-[#1a263a]"
                        >
                          <Shield className="h-4 w-4 text-[#6ee7b7]" />
                          Start 1930 Citizen Check
                        </Link>
                        <Link
                          href="/workbench"
                          className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#1a3e6f] px-5 text-sm font-medium text-[#f8fafc] hover:bg-[#23508e]"
                        >
                          Open Police Workbench
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                      <button
                        type="button"
                        onClick={openDemoVideo}
                        className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#cbd5e1] hover:text-[#f8fafc]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Watch 61-second walkthrough
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* z-near: foreground atmospheric depth ridge on Cover, and near-lens insulators plate on ENF */}
            {scene.align === "cover" && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-[-24px] bottom-0 z-30 h-[24vh] bg-gradient-to-t from-[#09101d] via-[#09101d]/55 to-transparent will-change-transform"
                style={{
                  transform: `translate3d(${pxNear.toFixed(1)}px, ${nearShift.toFixed(1)}px, 0)`,
                }}
              />
            )}
            {scene.id === "enf" && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-30 opacity-85 mix-blend-screen will-change-transform"
                style={{
                  transform: `translate3d(${pxNear.toFixed(1)}px, ${nearShift.toFixed(1)}px, 0) scale(1.06)`,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/parallax/layer-4-enf-near.jpg"
                  alt=""
                  className="h-full w-full object-cover object-bottom"
                />
              </div>
            )}
          </section>
        );
      })}

      {/* Video Modal */}
      <dialog
        ref={videoDialogRef}
        aria-labelledby="story-video-title"
        onClose={() => videoElRef.current?.pause()}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDemoVideo();
        }}
        className="dialog-material m-auto w-full max-w-4xl rounded-lg border border-[#334155] bg-[#0f172a] p-4 text-[#f1f5f9] shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-[#1e293b] pb-2.5">
          <h2 id="story-video-title" className="text-sm font-semibold text-[#f1f5f9]">
            SakshyaTrace 61-Second Walkthrough
          </h2>
          <button
            type="button"
            onClick={closeDemoVideo}
            aria-label="Close demo video"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#334155] text-[#cbd5e1] hover:bg-[#1e293b] hover:text-[#f8fafc]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-hidden rounded-md bg-[#020617]">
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
