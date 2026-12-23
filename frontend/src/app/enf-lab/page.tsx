"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileAudio,
  Lock,
  Radio,
  Scissors,
  ShieldAlert,
  Upload,
} from "lucide-react";
import {
  analyzeAndMatchAgainstIndiaRef,
  formatMmSs,
  type CollapsedIndiaRef,
  type EnfLabAnalysisResult,
} from "@/lib/enfMatcher";
import { EnfMatchChart } from "@/components/EnfMatchChart";

export default function EnfLabPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [refData, setRefData] = useState<CollapsedIndiaRef | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EnfLabAnalysisResult | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/enf/india_grid_ref_20261222.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CollapsedIndiaRef>;
      })
      .then((json) => {
        if (active) setRefData(json);
      })
      .catch(() => {
        if (active) setRefError("Could not load bundled Indian 50 Hz collapsed reference.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleFile = async (file: File) => {
    if (!refData) {
      setError("Reference archive is still loading. Please wait a moment and try again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const analysis = await analyzeAndMatchAgainstIndiaRef(file, refData);
      setResult(analysis);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not decode audio track from this file. Try a WAV, MP4, MOV, WebM, MP3, or M4A."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSplicedDemo = async () => {
    if (!refData) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/case_data/real_whu_spliced_call.wav");
      if (!res.ok) throw new Error("Sample spliced audio unavailable.");
      const blob = await res.blob();
      const file = new File([blob], "real_whu_spliced_call.wav", { type: "audio/wav" });
      const analysis = await analyzeAndMatchAgainstIndiaRef(file, refData);
      setResult(analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load spliced demo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#ECE8DF] text-[#0B1F3B]">
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-12">
        {/* Hero Header */}
        <section className="grid grid-cols-1 items-start gap-8 border-b border-[#BFD3E6] pb-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0B1F3B]">
              <Radio className="h-3.5 w-3.5 text-[#0f766e]" />
              50 Hz INDIAN NATIONAL GRID · MULTI-HARMONIC ENF LAB
            </div>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0B1F3B] sm:text-4xl sm:leading-[1.15]">
              Recover Stripped Timestamps &amp; Highlight Hidden Cuts Using India&apos;s 50 Hz Power Grid
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#223854] sm:text-base">
              WhatsApp and video editors strip EXIF dates and GPS tags—but they cannot easily erase the faint
              50/100/150/200 Hz hum of India&apos;s national power grid baked into indoor recordings. Upload any
              audio or video below to match it locally in your browser against our{" "}
              <strong className="font-semibold text-[#0B1F3B]">105.75-minute collapsed Indian 50 Hz reference</strong>{" "}
              and spotlight exact frequency jumps where a cut or splice occurred.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Link
                href="/enf-archive"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-4 text-xs font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
              >
                <span>Open Live 50 Hz Reference Archive (Record &amp; Save New Windows)</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Live Collapsed Reference Telemetry Box */}
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#BFD3E6] pb-3">
              <span className="text-xs font-bold tracking-wide text-[#0B1F3B] uppercase">
                Loaded Collapsed Reference
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-[#E5EEF6] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0B1F3B]">
                <Lock className="h-3 w-3" />
                100% On-Device
              </span>
            </div>
            {refError ? (
              <p className="mt-3 text-xs text-[#991b1b]">{refError}</p>
            ) : refData ? (
              <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[11px] text-[#455972]">Reference Window</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0B1F3B] tabular-nums">
                    22 Dec 2026 · 14:50–16:36 IST
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#455972]">Collapsed Duration</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0B1F3B] tabular-nums">
                    {refData.total_minutes} min ({refData.total_seconds.toLocaleString("en-IN")} s)
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#455972]">2-Phone Overlap Lock</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0f766e] tabular-nums">
                    r = {refData.overlap_pearson_r} (65.85 min)
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#455972]">Median Harmonic SNR</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#0B1F3B] tabular-nums">
                    {refData.median_snr_db} dB (100 / 200 Hz)
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 font-mono text-xs text-[#455972]">Loading 1-Hz reference archive…</p>
            )}
          </div>
        </section>

        {/* Interactive Upload & Match Workbench */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#0B1F3B]">
                1. Match Your Recording Against the Collapsed 50 Hz Reference
              </h2>
              <p className="mt-1 text-xs text-[#455972] sm:text-sm">
                Decodes audio or video locally via Web Audio API (0 bytes uploaded), extracts 50/100/150/200 Hz harmonics,
                aligns to the Indian grid archive, and highlights any abrupt cut or splice on the frequency graph.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !refData}
              onClick={handleLoadSplicedDemo}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-3.5 text-xs font-semibold text-[#0B1F3B] hover:bg-[#E5EEF6] disabled:opacity-50"
            >
              <Scissors className="h-3.5 w-3.5 text-[#991b1b]" />
              Try Spliced Audio Sample (Cut @ 01:31)
            </button>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept=".wav,.mp4,.mov,.webm,.mp3,.m4a,.ogg"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await handleFile(f);
              e.target.value = "";
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) await handleFile(f);
            }}
            className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${
              dragging
                ? "border-[#0B1F3B] bg-[#BFD3E6]/60"
                : "border-[#94a3b8] bg-[#F4F1EA] hover:border-[#0B1F3B]"
            }`}
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#ECE8DF] text-[#0B1F3B]">
              <Upload className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#0B1F3B]">
              {busy ? "Extracting 50/100/150/200 Hz harmonics & sliding against 105.75-min reference…" : "Drop an audio or video file here to match & check for cuts"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#455972]">
              WAV · MP4 · MOV · WebM · MP3 · M4A · Processed 100% inside your browser
            </p>
            <button
              type="button"
              disabled={busy || !refData}
              onClick={() => inputRef.current?.click()}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-sm font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
            >
              <FileAudio className="h-4 w-4" />
              {busy ? "Analyzing Frequency…" : "Choose Audio or Video File"}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-4 py-3 text-xs font-medium text-[#991b1b]"
            >
              {error}
            </div>
          )}

          {/* Analysis Results */}
          {result && (
            <div className="space-y-5">
              {/* Verdict Banner */}
              <div
                className={`rounded-lg border border-l-4 p-5 ${
                  result.cuts.length > 0
                    ? "border-[#991b1b]/35 border-l-[#991b1b] bg-[#fef2f2]"
                    : result.verdict === "MATCHED_CLEAN"
                      ? "border-[#0f766e]/35 border-l-[#0f766e] bg-[#f0fdfa]"
                      : "border-[#BFD3E6] border-l-[#0B1F3B] bg-[#F4F1EA]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-3xl">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
                      {result.cuts.length > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-[#991b1b]">
                          <ShieldAlert className="h-4 w-4" />
                          Edit / Cut Discontinuity Detected
                        </span>
                      ) : result.verdict === "MATCHED_CLEAN" ? (
                        <span className="inline-flex items-center gap-1.5 text-[#0f766e]">
                          <CheckCircle2 className="h-4 w-4" />
                          Timestamp Matched &amp; Frequency Continuous
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#0B1F3B]">
                          <Activity className="h-4 w-4" />
                          Frequency Inspection Complete
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-lg font-bold text-[#0B1F3B]">{result.verdictHeadline}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#223854] sm:text-sm">
                      {result.verdictDetail}
                    </p>
                  </div>

                  {/* Quick Stat Tiles */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 text-center">
                      <div className="font-mono text-sm font-bold text-[#0B1F3B] tabular-nums">
                        {result.primaryMatch?.matched ? result.primaryMatch.matchedIst : "No window lock"}
                      </div>
                      <div className="text-[10.5px] text-[#455972]">Matched IST</div>
                    </div>
                    <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 text-center">
                      <div className="font-mono text-sm font-bold text-[#0f766e] tabular-nums">
                        {result.primaryMatch
                          ? `${(Math.max(0, result.primaryMatch.correlationR) * 100).toFixed(1)}% (r = ${result.primaryMatch.correlationR.toFixed(4)})`
                          : "—"}
                      </div>
                      <div className="text-[10.5px] text-[#455972]">
                        {result.primaryMatch?.matched && result.primaryMatch.rmseMhz !== null
                          ? `Collapsed ENF Match · RMSE ${result.primaryMatch.rmseMhz} mHz · Offset ${result.primaryMatch.meanOffsetMhz ?? 0} mHz`
                          : result.primaryMatch?.rmseMhz !== null && result.primaryMatch?.rmseMhz !== undefined
                            ? `Collapsed ENF Match · RMSE ${result.primaryMatch.rmseMhz} mHz · z = ${result.primaryMatch.zScore ?? "n/a"}`
                            : "Collapsed ENF Match"}
                      </div>
                    </div>
                    <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 text-center">
                      <div className="font-mono text-sm font-bold text-[#0B1F3B] tabular-nums">
                        {result.enf.harmonicUsedHz} Hz
                      </div>
                      <div className="text-[10.5px] text-[#455972]">
                        SNR {result.enf.snrDbMedian.toFixed(1)} dB
                      </div>
                    </div>
                    <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 text-center">
                      <div
                        className={`font-mono text-sm font-bold tabular-nums ${
                          result.cuts.length > 0 ? "text-[#991b1b]" : "text-[#0f766e]"
                        }`}
                      >
                        {result.cuts.length}
                      </div>
                      <div className="text-[10.5px] text-[#455972]">Detected Cuts</div>
                    </div>
                  </div>
                </div>

                {/* Explicit Cut / Edit Breakdown */}
                {result.cuts.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-[#991b1b]/20 pt-3">
                    <div className="text-xs font-bold text-[#991b1b]">
                      Exact Cut / Splice Locations Highlighted on Frequency Graph:
                    </div>
                    {result.cuts.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#991b1b]/30 bg-[#FFFFFF] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Scissors className="h-4 w-4 shrink-0 text-[#991b1b]" />
                          <span className="font-semibold text-[#991b1b]">
                            Cut #{idx + 1} at {formatMmSs(c.cutSec)} ({c.cutSec.toFixed(1)}s)
                          </span>
                          <span className="text-[#223854]">
                            — {c.beforeHz.toFixed(4)} Hz → {c.afterHz.toFixed(4)} Hz (jump{" "}
                            <strong className="font-mono text-[#991b1b]">Δ{c.deltaHz.toFixed(4)} Hz</strong>)
                          </span>
                        </div>
                        <span className="rounded bg-[#fef2f2] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#991b1b]">
                          Highlighted: {formatMmSs(c.bandStartSec)}–{formatMmSs(c.bandEndSec)}
                        </span>
                      </div>
                    ))}
                    {result.clockJumpSec !== null && (
                      <div className="flex items-center gap-2 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-2 text-xs text-[#991b1b]">
                        <Clock className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>Reference Clock Jump Confirmed:</strong> Pre-cut and post-cut segments match different
                          points of the Indian grid separated by an unexpected{" "}
                          <strong className="font-mono">{result.clockJumpSec > 0 ? `+${result.clockJumpSec}s` : `${result.clockJumpSec}s`}</strong>{" "}
                          clock jump.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Interactive Frequency Chart with Highlighted Cuts */}
              {result.enf.timesSec.length > 0 && (
                <EnfMatchChart
                  timesSec={result.enf.timesSec}
                  extractedFreqs={result.enf.freqsHz50Scale}
                  refOverlayFreqs={result.refOverlayFreqs}
                  refOverlayIst={result.refOverlayIst}
                  cuts={result.cuts}
                  harmonicUsedHz={result.enf.harmonicUsedHz}
                  snrDbMedian={result.enf.snrDbMedian}
                />
              )}
            </div>
          )}
        </section>

        {/* How It Works — Clear Forensic Writing */}
        <section className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-6 sm:p-8">
          <h2 className="text-xl font-bold tracking-tight text-[#0B1F3B]">
            2. What We Do: Multi-Harmonic Indian 50 Hz ENF Forensics
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#223854]">
            India&apos;s national power grid nominally runs at 50.000 Hz, but real-time generation and load shifts make it
            drift continuously between ~49.89 Hz and ~50.18 Hz every second—creating a unique, unforgeable nationwide
            clock fingerprint.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] p-4">
              <div className="font-mono text-xs font-bold text-[#0f766e]">STEP 01 · HARMONIC FUSION</div>
              <h3 className="mt-1 text-sm font-bold text-[#0B1F3B]">Why 100 Hz &amp; 200 Hz Beat 50 Hz</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#455972]">
                Smartphone microphones aggressively high-pass filter 50 Hz (only 2.6–4.1 dB SNR), but the 2nd (100 Hz)
                and 4th (200 Hz) harmonics pass cleanly at 17–29 dB SNR. We extract and normalize across all four
                harmonics automatically.
              </p>
            </div>
            <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] p-4">
              <div className="font-mono text-xs font-bold text-[#0B1F3B]">STEP 02 · COLLAPSED REFERENCE</div>
              <h3 className="mt-1 text-sm font-bold text-[#0B1F3B]">Multi-Device Consensus Clock</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#455972]">
                We recorded two independent phones (Android 14 + NARZO 70x 5G) across a 65.85-minute overlap, verifying
                an identical grid wobble (<span className="font-mono font-semibold">r = 0.9671</span>), and collapsed
                them into a continuous 105.75-minute reference archive.
              </p>
            </div>
            <div className="rounded-md border border-[#BFD3E6] bg-[#FFFFFF] p-4">
              <div className="font-mono text-xs font-bold text-[#991b1b]">STEP 03 · BLIND MATCH &amp; CUT PROOF</div>
              <h3 className="mt-1 text-sm font-bold text-[#0B1F3B]">Zero-Metadata Recovery &amp; Splice Flags</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#455972]">
                Even if a file&apos;s filename and EXIF date are deleted, sliding Pearson correlation recovers the exact
                IST start time (0s to -1s error on unseen Phone 3), while abrupt Δf steps spotlight candidate audio/video
                cuts for examiner review.
              </p>
            </div>
          </div>
        </section>

        {/* Published Real-World Field Proof Gallery */}
        <section className="space-y-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[#0B1F3B]">
              3. Measured Indian 50 Hz Field Proof (22 Dec 2026)
            </h2>
            <p className="mt-1 text-xs text-[#455972] sm:text-sm">
              Empirical charts generated directly from real Indian smartphone recordings without synthetic grid simulation.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6">
            <figure className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
              <div className="border-b border-[#BFD3E6] px-5 py-3.5">
                <figcaption className="text-sm font-bold text-[#0B1F3B]">
                  Proof A · Two-Phone Overlap (r = 0.9671), 105.75-Min Collapsed Reference &amp; Multi-Harmonic SNR
                </figcaption>
                <p className="mt-0.5 text-xs text-[#455972]">
                  Phone 1 (Android 14 · 14:50–16:22 IST) and Phone 2 (NARZO 70x 5G · 15:16–16:36 IST) trace the exact same
                  Indian power-grid fluctuations down to millihertz precision, proving why 100 Hz &amp; 200 Hz fusion is
                  essential on mobile hardware.
                </p>
              </div>
              <div className="bg-[#FFFFFF] p-3 sm:p-4">
                <img
                  src="/enf/india_enf_collapse_chart.png"
                  alt="Real Indian 50 Hz National Grid ENF two-phone overlap, collapsed 105.75-minute reference, and 50/100/150/200 Hz harmonic SNR bar chart"
                  className="h-auto w-full rounded border border-[#E5EEF6]"
                />
              </div>
            </figure>

            <figure className="overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA]">
              <div className="border-b border-[#BFD3E6] px-5 py-3.5">
                <figcaption className="text-sm font-bold text-[#0B1F3B]">
                  Proof B · 3-Phone Blind Timestamp Recovery (Zero Metadata Used for Phone 3)
                </figcaption>
                <p className="mt-0.5 text-xs text-[#455972]">
                  Two unseen clips recorded on a third phone were blindly matched against the Phone 1+2 collapsed
                  reference with zero file timestamps: Clip 1 recovered at 15:56:11 IST (r = 0.8618, 0 s error) and Clip 2
                  recovered at 16:14:22 IST (r = 0.9970, -1 s error).
                </p>
              </div>
              <div className="bg-[#FFFFFF] p-3 sm:p-4">
                <img
                  src="/enf/india_3phone_jury_proof.png"
                  alt="3-phone live Indian 50 Hz grid proof showing blind timestamp recovery for Phone 3 Clip 1 (r=0.8618, 0s error) and Clip 2 (r=0.9970, -1s error)"
                  className="h-auto w-full rounded border border-[#E5EEF6]"
                />
              </div>
            </figure>
          </div>
        </section>

        {/* Honest Forensic Limits + Cross-Link */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-5 py-4 text-xs text-[#223854]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3B]" />
            <p className="max-w-3xl leading-relaxed">
              <strong className="font-semibold text-[#0B1F3B]">Forensic Guardrail:</strong> An ENF frequency jump is a
              strong candidate indicator of audio/video splicing, but can also occur from recorder pause-resume or VoIP
              packet drops. Absence of a jump is not standalone proof of authenticity. Always corroborate with container
              and bank/CDR records.
            </p>
          </div>
          <Link
            href="/verify"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-4 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B]"
          >
            Full Multi-File Verify
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>
    </div>
  );
}
