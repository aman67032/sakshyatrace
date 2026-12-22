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
  tag?: string;
}

const SCENES: SceneDef[] = [
  {
    id: "cover",
    image: "/parallax/scene-1-cover.jpg",
    alt: "Dimly lit digital forensics examination room at dusk with brushed-steel desk and glass windows",
    align: "cover",
    headline: "SAKSHYATRACE",
    body: "Local-first digital evidence triage. Every alert links directly to its raw SHA-256 source.",
  },
  {
    id: "receipt",
    image: "/parallax/scene-2-receipt.jpg",
    alt: "Evidence table showing a printed bank ledger sheet, paper payment receipt, and brass calipers",
    align: "left",
    headline: "Receipts change. Ledgers do not.",
    body: "When a chat claims Rs 45,000 and the bank CSV records Rs 4,500 on the same UTR, SakshyaTrace flags the exact row and PDF metadata edit signature side by side.",
    detail: "8 / 8 source linkage across CASE-SYN-001",
    tag: "Cross-check",
  },
  {
    id: "vault",
    image: "/parallax/scene-3-vault.jpg",
    alt: "Symmetrical corridor inside an archival evidence vault with matte dark-steel lockers",
    align: "right",
    headline: "Locked bytes. Clear chain.",
    body: "Every receipt, WhatsApp export, bank CSV, call log, audio clip, and video receives a read-only SHA-256 fingerprint on intake. Post-intake integrity stays separated from origin verification.",
    detail: "Append-only SHA-256 review decision chain · ~3.8 min local audio cap",
    tag: "Chain of custody",
  },
  {
    id: "enf",
    image: "/parallax/scene-4-enf.jpg",
    alt: "High-voltage electrical transmission towers against a deep twilight sky",
    align: "center",
    headline: "Grid frequency inside audio.",
    body: "When metadata is stripped from an indoor recording, 50, 100, and 150 Hz Electric Network Frequency analysis aligns the clip against a reference grid log and flags candidate splice jumps. Local audio processing is capped at ~3.8 min per clip.",
    detail: "ENF-WHU H1/003.wav: r = 0.9489, discontinuity at 91.0 s",
    tag: "ENF analysis",
  },
  {
    id: "finale",
    image: "/parallax/scene-5-finale.jpg",
    alt: "Judicial study desk at twilight with a linen-bound dossier and fountain pen",
    align: "center",
    headline: "Structured for BSA Sec. 63(4) review.",
    body: "Draft worksheet pre-fills SHA-256 digests and device custody fields into a Part A and Part B Schedule for manual officer review and signature. Automated court filing and live bank/grid connectors are Target design.",
    detail: "Target design: Part A/B automated filing, live bank & grid feeds",
    tag: "Target design",
  },
];

export function SakshyaParallaxStory() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoDialogRef = useRef<HTMLDialogElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const [scrollY, setScrollY] = useState(0);
  const [vh, setVh] = useState(900);
  const [vw, setVw] = useState(1440);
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
      const w = window.innerWidth || 1440;
      setScrollY(y);
      setVh(h);
      setVw(w);
      setShowChrome(y > Math.max(40, h * 0.06));
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (mq.matches || e.pointerType !== "mouse") return;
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
    <div ref={containerRef} className="relative bg-[#081825] text-[#fff8e6]">
      {/* Bar-free corner chrome: hidden at p = 0, revealed cleanly on scroll */}
      <header
        aria-hidden={!showChrome}
        className={`fixed inset-x-0 top-0 z-40 flex items-center justify-between gap-2 px-3 py-3 transition-opacity duration-300 sm:px-8 sm:py-4 ${
          showChrome
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none invisible opacity-0"
        }`}
      >
        <Link
          href="/"
          tabIndex={showChrome ? 0 : -1}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#bfcfde]/40 bg-[#081825] px-2.5 py-1.5 text-[#fff8e6] sm:min-h-[38px] sm:px-3"
        >
          <BrandLogo className="h-5 w-5 shrink-0" tone="light" />
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">SakshyaTrace</span>
        </Link>

        <nav
          aria-label="Primary actions"
          className="flex items-center gap-1.5 sm:gap-2"
        >
          <Link
            href="/verify"
            tabIndex={showChrome ? 0 : -1}
            className="pressable inline-flex min-h-[44px] items-center rounded-md border border-[#bfcfde]/40 bg-[#081825] px-2.5 text-[11px] font-medium text-[#fff8e6] hover:bg-[#2d120d] sm:min-h-[38px] sm:px-3.5 sm:text-xs"
          >
            Citizen
            <span className="hidden sm:inline">&nbsp;Check</span>
          </Link>
          <Link
            href="/workbench"
            tabIndex={showChrome ? 0 : -1}
            className="pressable inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[#bfcfde]/30 bg-[#2d120d] px-3 text-[11px] font-medium text-[#fff8e6] hover:bg-[#1f0c09] sm:min-h-[38px] sm:gap-1.5 sm:px-3.5 sm:text-xs"
          >
            Workbench
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </nav>
      </header>

      {/* Five full-bleed multi-plane 2.5D parallax scenes (tuned for both desktop and mobile) */}
      {SCENES.map((scene, idx) => {
        const isMobile = vw < 640;
        const depthScale = isMobile ? 0.58 : 1;
        const sceneTop = idx * vh;
        const progress = (scrollY - sceneTop) / Math.max(1, vh);
        const clamped = Math.max(-1, Math.min(1, progress));

        // Compositor-only multi-plane drift (scroll on mobile + opposing pointer on desktop)
        const bgShift = reducedMotion ? 0 : clamped * -42 * depthScale;
        const bgScale = reducedMotion ? 1.02 : (isMobile ? 1.06 : 1.08) + Math.abs(clamped) * 0.03;
        const pxBg = reducedMotion || isMobile ? 0 : pointer.x * -10;
        const pyBg = reducedMotion || isMobile ? 0 : pointer.y * -6;
        const pxMid = reducedMotion || isMobile ? 0 : pointer.x * 8;
        const pxNear = reducedMotion || isMobile ? 0 : pointer.x * 20;
        const midShift = reducedMotion ? 0 : clamped * -72 * depthScale;
        const nearShift = reducedMotion ? 0 : clamped * -122 * depthScale;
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
            className="relative flex min-h-[92dvh] w-full items-center overflow-hidden border-b border-[#bfcfde]/25 sm:min-h-[100dvh]"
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

            {/* z-mid architectural calibration layer for multi-plane depth on desktop & mobile */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 opacity-30 will-change-transform"
              style={{
                transform: `translate3d(${pxMid.toFixed(1)}px, ${(midShift * 0.45).toFixed(1)}px, 0)`,
              }}
            >
              <div className="mx-3 h-full max-w-[1280px] border-x border-[#bfcfde]/30 sm:mx-auto" />
            </div>

            {/* Optical contrast scrim: Deep Blue #081825 ground tint for crisp legibility */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-10 ${
                scene.align === "left"
                  ? "bg-gradient-to-b from-[#081825]/85 via-[#081825]/72 to-[#081825]/90 md:bg-gradient-to-r md:from-[#081825]/94 md:via-[#081825]/68 md:to-[#081825]/20"
                  : scene.align === "right"
                    ? "bg-gradient-to-b from-[#081825]/85 via-[#081825]/72 to-[#081825]/90 md:bg-gradient-to-l md:from-[#081825]/94 md:via-[#081825]/68 md:to-[#081825]/20"
                    : "bg-gradient-to-b from-[#081825]/76 via-[#081825]/58 to-[#081825]/92"
              }`}
            />

            {/* z-mid: cover title OR scene narrative pocket */}
            <div
              className="relative z-20 mx-auto w-full max-w-[1280px] px-4 py-16 will-change-transform sm:px-10 sm:py-20"
              style={{
                transform: `translate3d(0, ${midShift.toFixed(1)}px, 0)`,
                opacity: titleOpacity,
              }}
            >
              {scene.align === "cover" ? (
                <div className="flex flex-col items-center text-center">
                  <Link href="/" aria-label="Go to home page">
                    <BrandLogo className="mb-4 h-10 w-10 sm:mb-5 sm:h-12 sm:w-12" tone="light" />
                  </Link>
                  <h1 className="select-none text-[clamp(2.15rem,11vw,8.5rem)] font-semibold leading-[0.95] tracking-[-0.04em] text-[#fff8e6]">
                    {scene.headline}
                  </h1>
                  <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-[#eef3f7] sm:mt-5 sm:text-lg">
                    Local-first digital forensics triage for cybercrime cases. Cross-checks UPI
                    receipts, WhatsApp chats, bank CSVs, and 50 Hz audio/video hum, with every alert
                    linked to its raw SHA-256 source and a draft BSA 2023 Sec. 63(4) worksheet.
                  </p>

                  <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-2.5 sm:mt-7 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
                    <Link
                      href="/verify"
                      className="pressable inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md border border-[#bfcfde]/50 bg-[#081825] px-5 text-sm font-medium text-[#fff8e6] hover:bg-[#2d120d]"
                    >
                      <Shield className="h-4 w-4 text-[#bfcfde]" />
                      1930 Citizen Check (0 uploads)
                    </Link>
                    <Link
                      href="/workbench"
                      className="pressable inline-flex min-h-[46px] items-center justify-center gap-2 rounded-md border border-[#bfcfde]/30 bg-[#2d120d] px-5 text-sm font-medium text-[#fff8e6] hover:bg-[#1f0c09]"
                    >
                      <UserCheck className="h-4 w-4" />
                      Investigator Workbench
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>

                  {/* Evidence Specification Strip (opaque flat surface, no blur) */}
                  <dl className="mt-8 grid w-full max-w-[920px] grid-cols-2 divide-y divide-[#bfcfde]/25 border border-[#bfcfde]/35 bg-[#081825] sm:mt-10 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="px-3 py-2.5 text-left sm:px-4 sm:py-3.5">
                      <dt className="text-[10.5px] text-[#bfcfde] sm:text-[11px]">Source linkage</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold text-[#fff8e6] tabular-nums sm:text-base">
                        8 / 8 (100%)
                      </dd>
                    </div>
                    <div className="px-3 py-2.5 text-left sm:px-4 sm:py-3.5">
                      <dt className="text-[10.5px] text-[#bfcfde] sm:text-[11px]">ENF-WHU 100 Hz</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold text-[#fff8e6] tabular-nums sm:text-base">
                        r = 0.9489
                      </dd>
                    </div>
                    <div className="px-3 py-2.5 text-left sm:px-4 sm:py-3.5">
                      <dt className="text-[10.5px] text-[#bfcfde] sm:text-[11px]">Local audio cap</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold text-[#fff8e6] tabular-nums sm:text-base">
                        ~3.8 min
                      </dd>
                    </div>
                    <div className="px-3 py-2.5 text-left sm:px-4 sm:py-3.5">
                      <dt className="text-[10.5px] text-[#bfcfde] sm:text-[11px]">False positives</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold text-[#fff8e6] tabular-nums sm:text-base">
                        0 / 2 controls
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
                  {scene.tag && (
                    <span
                      className={`mb-3 inline-block rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                        scene.tag === "Target design"
                          ? "border-[#940400] bg-[#940400] text-[#fff8e6]"
                          : "border-[#bfcfde]/40 bg-[#2d120d] text-[#fff8e6]"
                      }`}
                    >
                      {scene.tag}
                    </span>
                  )}
                  <h2 className="text-[clamp(2rem,4.5vw,3.5rem)] font-semibold leading-[1.08] tracking-[-0.025em] text-[#fff8e6]">
                    {scene.headline}
                  </h2>
                  <p className="mt-4 text-[15px] leading-relaxed text-[#eef3f7] sm:text-base">
                    {scene.body}
                  </p>
                  {scene.detail && (
                    <p className="mt-5 font-mono text-xs text-[#bfcfde] tabular-nums">
                      {scene.detail}
                    </p>
                  )}

                  {/* ENF waveform graphic on Scene 4 */}
                  {scene.id === "enf" && (
                    <div className="mt-7 overflow-hidden rounded-md border border-[#bfcfde]/40 bg-[#081825] p-3">
                      <svg
                        viewBox="0 0 560 72"
                        className="h-16 w-full"
                        role="img"
                        aria-label="50 Hz ENF frequency trace with splice discontinuity"
                      >
                        <path
                          d="M10,44 C60,24 110,56 160,36 C210,18 245,48 272,42"
                          fill="none"
                          stroke="#bfcfde"
                          strokeWidth="2.5"
                        />
                        <line
                          x1="280"
                          y1="8"
                          x2="280"
                          y2="64"
                          stroke="#940400"
                          strokeWidth="2"
                          strokeDasharray="4 4"
                        />
                        <path
                          d="M288,22 C340,48 390,18 445,38 C495,54 525,28 550,30"
                          fill="none"
                          stroke="#940400"
                          strokeWidth="2.5"
                        />
                        <rect x="288" y="3" width="76" height="16" rx="3" fill="#940400" />
                        <text
                          x="294"
                          y="14"
                          fontSize="10"
                          fill="#fff8e6"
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
                          className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#bfcfde]/50 bg-[#081825] px-5 text-sm font-medium text-[#fff8e6] hover:bg-[#2d120d]"
                        >
                          <Shield className="h-4 w-4 text-[#bfcfde]" />
                          Start 1930 Citizen Check
                        </Link>
                        <Link
                          href="/workbench"
                          className="pressable inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#bfcfde]/30 bg-[#2d120d] px-5 text-sm font-medium text-[#fff8e6] hover:bg-[#1f0c09]"
                        >
                          Open Police Workbench
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                      <button
                        type="button"
                        onClick={openDemoVideo}
                        className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#bfcfde] hover:text-[#fff8e6]"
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
                className="pointer-events-none absolute inset-x-[-24px] bottom-0 z-30 h-[24vh] bg-gradient-to-t from-[#081825] via-[#081825]/60 to-transparent will-change-transform"
                style={{
                  transform: `translate3d(${pxNear.toFixed(1)}px, ${nearShift.toFixed(1)}px, 0)`,
                }}
              />
            )}
            {scene.id === "enf" && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-30 opacity-60 will-change-transform"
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
        className="dialog-material m-auto w-full max-w-4xl rounded-lg border border-[#bfcfde]/40 bg-[#081825] p-4 text-[#fff8e6]"
      >
        <div className="mb-3 flex items-center justify-between gap-4 border-b border-[#bfcfde]/25 pb-2.5">
          <h2 id="story-video-title" className="text-sm font-semibold text-[#fff8e6]">
            SakshyaTrace 61-Second Walkthrough
          </h2>
          <button
            type="button"
            onClick={closeDemoVideo}
            aria-label="Close demo video"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#bfcfde]/40 text-[#bfcfde] hover:bg-[#2d120d] hover:text-[#fff8e6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-hidden rounded-md bg-[#0b0b0b]">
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
