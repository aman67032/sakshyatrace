"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eye, Gauge, MapPin, Pause, Play, Radio, Scissors, ShieldAlert, X } from "lucide-react";
import {
  analyzePcmSamples,
  type PcmEnfAnalysis,
  type VideoContainerReport,
} from "@/lib/forensicScanner";

const VISUAL_LEAK_VECTORS = [
  {
    id: "pin",
    label: "UPI / ATM / Phone PIN",
    risk: "Hand angle, thumb travel & tap timing can narrow down PINs even when the screen is turned away.",
    fix: "Cover keypad with your free hand / blur hands before sharing.",
  },
  {
    id: "lips",
    label: "Lip-reading & muted speech",
    risk: "Close-up mouth motion can leak spoken words or context from silent CCTV/clips.",
    fix: "Crop or blur lower face when private speech isn't meant to be public.",
  },
  {
    id: "pen",
    label: "Handwriting & signature",
    risk: "Pen path + scratch audio can reveal notes, cheques, or signatures written on screen.",
    fix: "Cut the frame or mute audio while writing.",
  },
  {
    id: "reflection",
    label: "Screen / glasses / mirror glare",
    risk: "Reflected surfaces can expose OTPs, WhatsApp chats, bank balances, or monitors.",
    fix: "Inspect glossy surfaces at 0.5x and mask reflections.",
  },
  {
    id: "docs",
    label: "IDs, QR codes & labels",
    risk: "Aadhaar/PAN cards, courier labels, license plates, and even shredded strips can be reconstructed.",
    fix: "Pixelate documents, QR codes, and background text.",
  },
  {
    id: "audio_keys",
    label: "Keystroke / call audio",
    risk: "Keyboard click timing and faint background speech can leak passwords or speaker identity.",
    fix: "Mute or replace the audio track in sensitive windows.",
  },
] as const;

interface RiskMarker {
  id: string;
  vectorId: string;
  label: string;
  sec: number;
}

/** 2-stage (4th-order) Butterworth low-pass filter at 200 Hz before downsampling to prevent speech aliasing into 50/100/150 Hz bins. */
function lowPass200Hz(input: Float32Array, sr: number): Float32Array {
  if (sr <= 450) return input;
  const fc = 200;
  const k = Math.tan((Math.PI * fc) / sr);
  const k2 = k * k;
  const stages = [1 / 0.5411961, 1 / 1.306563]; // 4th-order Butterworth Q factors
  let cur = new Float32Array(input);
  for (const invQ of stages) {
    const norm = 1 / (1 + k * invQ + k2);
    const b0 = k2 * norm;
    const b1 = 2 * b0;
    const b2 = b0;
    const a1 = 2 * (k2 - 1) * norm;
    const a2 = (1 - k * invQ + k2) * norm;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < cur.length; i++) {
      const x0 = cur[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      cur[i] = y0;
    }
  }
  return cur;
}

interface VideoForensicInspectorProps {
  videoUrl: string;
  fileName: string;
  mode: "CITIZEN_PRIVACY" | "POLICE_TRIAGE";
  containerReport?: VideoContainerReport | null;
}

export function VideoForensicInspector({
  videoUrl,
  fileName,
  mode,
  containerReport,
}: VideoForensicInspectorProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevRowLumRef = useRef<number[] | null>(null);
  const nextMarkerIdRef = useRef(1);
  const lastHudSyncRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [slowMo, setSlowMo] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [opticalRipplePct, setOpticalRipplePct] = useState(0);
  const [enfResult, setEnfResult] = useState<PcmEnfAnalysis | null>(null);
  const [decodingAudio, setDecodingAudio] = useState(false);
  const [markers, setMarkers] = useState<RiskMarker[]>([]);

  const addMarker = (vectorId: string, label: string) => {
    const sec = Number((videoRef.current?.currentTime ?? currentTime).toFixed(1));
    setMarkers((prev) => {
      if (prev.some((m) => m.vectorId === vectorId && m.sec === sec)) return prev;
      const id = `${vectorId}-${sec}-${nextMarkerIdRef.current++}`;
      return [...prev, { id, vectorId, label, sec }].sort((a, b) => a.sec - b.sec);
    });
  };

  // Decode audio track from video in browser via Web Audio API for 50Hz vs 60Hz ENF analysis
  useEffect(() => {
    let cancelled = false;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setOpticalRipplePct(0);
    setEnfResult(null);
    setMarkers([]);
    prevRowLumRef.current = null;

    const decodeTrack = async () => {
      setDecodingAudio(true);
      try {
        const res = await fetch(videoUrl);
        const buf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        try {
          const audioBuf = await ctx.decodeAudioData(buf.slice(0));
          const ch0 = audioBuf.getChannelData(0);
          const sr = audioBuf.sampleRate;
          const decim = sr > 2000 ? Math.max(1, Math.floor(sr / 1000)) : 1;
          const filtered = decim > 1 ? lowPass200Hz(ch0, sr) : ch0;
          const out = new Float32Array(Math.floor(filtered.length / decim));
          for (let i = 0; i < out.length; i++) {
            out[i] = filtered[i * decim];
          }
          const analysis = analyzePcmSamples(out, sr / decim);
          if (!cancelled) setEnfResult(analysis);
        } finally {
          await ctx.close().catch(() => {});
        }
      } catch {
        if (!cancelled) {
          setEnfResult({
            reliable: false,
            gridFamilyHz: null,
            harmonicUsedHz: 50,
            snrDbMedian: 0,
            timesSec: [],
            freqsHz50Scale: [],
            splices: [],
            activeLeakWindows: [],
          });
        }
      } finally {
        if (!cancelled) setDecodingAudio(false);
      }
    };
    decodeTrack();
    return () => {
      cancelled = true;
    };
  }, [videoUrl]);

  // Keep playbackRate synced to slowMo toggle (0.5x forensic slow-motion vs 1.0x)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = slowMo ? 0.5 : 1.0;
    }
  }, [slowMo, videoUrl]);

  // Live rolling-shutter horizontal scanline luminance ripple analyzer
  useEffect(() => {
    let rafId = 0;
    if (!sampleCanvasRef.current && typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 48;
      sampleCanvasRef.current = c;
    }

    const renderFrame = () => {
      const vid = videoRef.current;
      const hud = hudCanvasRef.current;
      const samp = sampleCanvasRef.current;
      if (vid && hud && samp && vid.readyState >= 2) {
        const sCtx = samp.getContext("2d", { willReadFrequently: true });
        const hCtx = hud.getContext("2d");
        if (sCtx && hCtx) {
          try {
            sCtx.drawImage(vid, 0, 0, samp.width, samp.height);
            const img = sCtx.getImageData(0, 0, samp.width, samp.height).data;
            const rowLum: number[] = [];
            for (let y = 0; y < samp.height; y++) {
              let sum = 0;
              for (let x = 0; x < samp.width; x++) {
                const idx = (y * samp.width + x) * 4;
                sum += 0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2];
              }
              rowLum.push(sum / samp.width);
            }

            // Subtract previous frame's row profile so static horizontal texture cancels out,
            // isolating temporal rolling-shutter AC banding across scanlines.
            const prev = prevRowLumRef.current;
            const temporalRow = prev && prev.length === rowLum.length
              ? rowLum.map((v, y) => v - prev[y])
              : rowLum.map(() => 0);
            prevRowLumRef.current = rowLum;

            let diffEnergy = 0;
            const meanLum = rowLum.reduce((a, b) => a + b, 0) / Math.max(1, rowLum.length);
            const diffs: number[] = [];
            for (let y = 1; y < temporalRow.length - 1; y++) {
              const d = temporalRow[y] - 0.5 * (temporalRow[y - 1] + temporalRow[y + 1]);
              diffs.push(d);
              diffEnergy += Math.abs(d);
            }
            const normRipple = Math.min(100, ((diffEnergy / Math.max(1, diffs.length)) / Math.max(12, meanLum)) * 650);

            const now = performance.now();
            if (now - lastHudSyncRef.current >= 80) {
              lastHudSyncRef.current = now;
              setCurrentTime(vid.currentTime);
              setOpticalRipplePct(Number(normRipple.toFixed(1)));
            }

            // Draw live forensic scanline HUD overlay
            const w = hud.width;
            const h = hud.height;
            hCtx.clearRect(0, 0, w, h);

            // Subtle moving scan bar
            const scanY = ((vid.currentTime * (slowMo ? 55 : 110)) % h);
            hCtx.strokeStyle = "rgba(14, 116, 144, 0.55)";
            hCtx.lineWidth = 1.5;
            hCtx.beginPath();
            hCtx.moveTo(0, scanY);
            hCtx.lineTo(w, scanY);
            hCtx.stroke();

            // Right-edge rolling-shutter row waveform
            const stripX = w - 68;
            hCtx.fillStyle = "rgba(15, 23, 42, 0.62)";
            hCtx.fillRect(stripX - 8, 8, 68, h - 16);
            hCtx.strokeStyle = "#38BDF8";
            hCtx.lineWidth = 1.4;
            hCtx.beginPath();
            diffs.forEach((d, idx) => {
              const py = 14 + (idx / Math.max(1, diffs.length - 1)) * (h - 28);
              const px = stripX + 26 + Math.max(-22, Math.min(22, d * 2.2));
              if (idx === 0) hCtx.moveTo(px, py);
              else hCtx.lineTo(px, py);
            });
            hCtx.stroke();
          } catch {
            // Cross-origin video frames skip pixel read safely
          }
        }
      }
      if (playing) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    return () => cancelAnimationFrame(rafId);
  }, [playing, slowMo]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.playbackRate = slowMo ? 0.5 : 1.0;
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const seekTo = (sec: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = Math.max(0, Math.min(duration || sec, sec));
    setCurrentTime(vid.currentTime);
  };

  const gps = containerReport?.gpsCoordinates ?? null;
  const encoders = containerReport?.encoderSignatures?.join(", ") ?? "Container inspected";

  const gridLabel = decodingAudio
    ? "Extracting audio track for 50/60 Hz mains hum…"
    : enfResult?.reliable
      ? enfResult.gridFamilyHz === 50
        ? `50 Hz Mains Lock (${enfResult.harmonicUsedHz} Hz harmonic · SNR ${enfResult.snrDbMedian} dB — India / Eurasia Grid)`
        : `60 Hz Mains Lock (${enfResult.harmonicUsedHz} Hz harmonic · SNR ${enfResult.snrDbMedian} dB — Americas / 60 Hz Grid)`
      : `No reliable 50/60 Hz audio hum (SNR ${enfResult?.snrDbMedian ?? 0} dB < 6.5 dB — outdoor, muted, or music bed)`;

  // Build SVG polyline for ENF frequency curve if available
  const times = enfResult?.timesSec ?? [];
  const freqs = enfResult?.freqsHz50Scale ?? [];
  let svgPath = "";
  if (times.length >= 2) {
    const fMin = Math.min(...freqs) - 0.01;
    const fMax = Math.max(...freqs) + 0.01;
    const tMax = Math.max(duration || 1, times[times.length - 1] || 1);
    svgPath = times
      .map((t, idx) => {
        const x = (t / tMax) * 500;
        const y = 62 - ((freqs[idx] - fMin) / Math.max(0.005, fMax - fMin)) * 50;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }
  const playheadX =
    duration > 0 ? Math.min(500, Math.max(0, (currentTime / duration) * 500)) : 0;

  return (
    <div className="flex flex-col gap-3.5 rounded-xl border border-slate-300 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-[#1F497D]" />
          <span className="text-xs font-bold text-slate-900">
            Live 50/100 Hz Video Forensic HUD — {fileName}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSlowMo((s) => !s)}
            className={`pressable inline-flex min-h-[32px] items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold ${
              slowMo
                ? "border-[#1F497D] bg-blue-50 text-[#1F497D]"
                : "border-slate-300 bg-white text-slate-700"
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            {slowMo ? "0.5x Forensic Slow-Mo ON" : "1.0x Normal Speed"}
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="pressable inline-flex min-h-[32px] items-center gap-1 rounded-md bg-[#1F497D] px-3 py-1 text-xs font-semibold text-white hover:bg-[#16375F]"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Pause scan" : "Play & scan live"}
          </button>
        </div>
      </div>

      {/* Video Viewport + Rolling-Shutter Scanline Overlay */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-slate-300 bg-slate-950 lg:col-span-7">
          <div className="relative">
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              className="max-h-[270px] w-full object-contain"
            />
            <canvas
              ref={hudCanvasRef}
              width={480}
              height={250}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          </div>
          <div className="flex items-center justify-between bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-slate-200">
            <span>
              t = {currentTime.toFixed(2)}s / {(duration || 0).toFixed(2)}s ({slowMo ? "0.5x" : "1.0x"})
            </span>
            <span className="text-sky-300">
              100 Hz Scanline Ripple: {opticalRipplePct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Right Telemetry: Location / Grid Physics / Cut Windows */}
        <div className="flex flex-col gap-2.5 lg:col-span-5">
          {/* 1. Location & Container Provenance */}
          <div
            className={`rounded-lg border p-3 text-xs ${
              gps
                ? "border-red-300 bg-red-50/70 text-red-950"
                : "border-slate-200 bg-slate-50 text-slate-800"
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold">
              <MapPin className={`h-3.5 w-3.5 ${gps ? "text-red-700" : "text-[#1F497D]"}`} />
              {gps ? `Embedded GPS Exposed: ${gps}` : "Container GPS Atom: Stripped / Absent"}
            </div>
            <p className="mt-1 text-[11.5px] leading-snug text-slate-700">
              Encoder trail: <span className="font-mono font-semibold">{encoders}</span>.{" "}
              {gps
                ? mode === "CITIZEN_PRIVACY"
                  ? "WARNING: Raw phone GPS coordinates are inside this video file. Strip metadata before posting online."
                  : "Investigative lead: ISO-6709 capture coordinates recovered directly from MP4 container bytes."
                : "Platform transcoder removed street GPS; falling back to 50/60 Hz power-grid signature."}
            </p>
          </div>

          {/* 2. 50Hz vs 60Hz Grid Physics Truth */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="font-bold text-slate-900">Power-Grid Frequency Signature</div>
            <p className="mt-1 text-[11.5px] leading-snug text-slate-700">{gridLabel}</p>
            <p className="mt-1 text-[10.5px] text-slate-500">
              Forensic note: India&apos;s single synchronized 50 Hz grid proves indoor mains presence,
              50 Hz vs. 60 Hz country zone, and splice timing — not street-level GPS by itself.
            </p>
          </div>

          {/* 3. Actionable Cut / Redaction or Tamper Segments */}
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              {mode === "CITIZEN_PRIVACY" ? (
                <>
                  <Scissors className="h-3.5 w-3.5 text-amber-700" />
                  Witness / Citizen Privacy Redaction Guide
                </>
              ) : (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 text-[#1F497D]" />
                  Suspect Video Splice &amp; Grid-Lock Windows
                </>
              )}
            </div>

            <div className="mt-1.5 flex flex-col gap-1.5 text-[11.5px]">
              {enfResult && enfResult.splices.map((sp) => (
                <button
                  key={sp.cutSec}
                  type="button"
                  onClick={() => seekTo(sp.cutSec)}
                  className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-left font-medium text-red-900 hover:bg-red-100"
                >
                  Jump to <strong>{sp.cutSec}s</strong> — Abrupt ENF step jump (Δf{" "}
                  {sp.deltaHz} Hz) indicates candidate cut.
                </button>
              ))}

              {enfResult && enfResult.activeLeakWindows.length > 0 ? (
                enfResult.activeLeakWindows.slice(0, 2).map((w, idx) => (
                  <button
                    key={`${w.startSec}-${idx}`}
                    type="button"
                    onClick={() => seekTo(w.startSec)}
                    className="rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-left text-amber-950 hover:bg-amber-100/70"
                  >
                    <strong>
                      [{w.startSec}s – {w.endSec}s]
                    </strong>{" "}
                    {mode === "CITIZEN_PRIVACY"
                      ? `Strong indoor ${enfResult.harmonicUsedHz} Hz mains lock — mute/notch-filter audio & blur visible windows/landmarks in this segment.`
                      : `${w.reason} — compare segment against regional Grid-India timestamp log.`}
                  </button>
                ))
              ) : (
                <p className="text-slate-600">
                  {mode === "CITIZEN_PRIVACY"
                    ? gps
                      ? "Re-export or strip MP4 container atoms (ffmpeg -map_metadata -1) to remove embedded GPS before sharing."
                      : "No 50/60 Hz mains hum leak or embedded GPS found; visually check background signboards/reflections at 0.5x speed."
                    : "No abrupt ENF splice jump detected in audio track; scrub 0.5x timeline below to inspect optical lighting transitions."}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Synchronized Live ENF Trace Bar */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700">
          <span>
            Live Audio Grid Trace ({enfResult?.harmonicUsedHz ?? 50} Hz band normalized to mains scale
            {duration > 220 ? " · first 220s analyzed in browser" : ""})
          </span>
          <span className="font-mono text-slate-500">Click bar to seek video</span>
        </div>
        <svg
          viewBox="0 0 500 68"
          className="h-14 w-full cursor-pointer rounded bg-white ring-1 ring-slate-200"
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
            seekTo(ratio * duration);
          }}
        >
          <line x1="0" y1="34" x2="500" y2="34" stroke="#E2E8F0" strokeDasharray="4 3" />
          {svgPath ? (
            <polyline fill="none" stroke="#0E7490" strokeWidth="2" points={svgPath} />
          ) : (
            <text x="250" y="38" textAnchor="middle" fontSize="11" fill="#64748B">
              {decodingAudio
                ? "Analyzing audio frequency track…"
                : "Low/absent mains hum (< 6.5 dB SNR) — trace suppressed"}
            </text>
          )}
          {enfResult?.splices.map((sp) => {
            const sx = duration > 0 ? (sp.cutSec / duration) * 500 : 250;
            return (
              <line
                key={sp.cutSec}
                x1={sx}
                y1="0"
                x2={sx}
                y2="68"
                stroke="#B91C1C"
                strokeWidth="1.8"
                strokeDasharray="3 2"
              />
            );
          })}
          <line x1={playheadX} y1="0" x2={playheadX} y2="68" stroke="#1F497D" strokeWidth="2" />
        </svg>
      </div>

      {/* Local AI Side-Channel Privacy Checklist (zero cloud AI, manual timestamp markers) */}
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Eye className="h-4 w-4 text-amber-700" />
            {mode === "CITIZEN_PRIVACY"
              ? "AI Video Privacy Leak Checklist (Mark Frames to Blur / Cut)"
              : "Side-Channel Exposure Checklist (Lead-Generation Review Only)"}
          </div>
          <span className="font-mono text-[10.5px] text-slate-500">
            0 bytes sent to cloud AI
          </span>
        </div>

        <p className="mt-1 text-[11px] leading-snug text-slate-600">
          Multimodal AI (e.g. GPT-6.3 Astra-class models) can infer sensitive data from motion and
          reflections—not just what is clearly visible. Scrub at 0.5x and mark risky timestamps locally.
        </p>

        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {VISUAL_LEAK_VECTORS.map((v) => (
            <div
              key={v.id}
              className="flex flex-col justify-between gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-[11px]"
            >
              <div>
                <div className="font-bold text-slate-900">{v.label}</div>
                <p className="mt-0.5 leading-snug text-slate-600">{v.risk}</p>
                {mode === "CITIZEN_PRIVACY" && (
                  <p className="mt-1 text-[10.5px] font-medium text-amber-800">Fix: {v.fix}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => addMarker(v.id, v.label)}
                className="inline-flex w-fit items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-800 hover:bg-slate-100"
              >
                Mark @ {currentTime.toFixed(1)}s
              </button>
            </div>
          ))}
        </div>

        {markers.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-2">
            <span className="text-[11px] font-semibold text-slate-700">Marked windows:</span>
            {markers.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-950"
              >
                <button
                  type="button"
                  onClick={() => seekTo(m.sec)}
                  className="hover:underline"
                >
                  {m.sec.toFixed(1)}s · {m.label}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${m.label} marker`}
                  onClick={() => setMarkers((prev) => prev.filter((x) => x.id !== m.id))}
                  className="text-amber-700 hover:text-amber-950"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <p className="mt-2 text-[10.5px] text-slate-500">
          Boundary: Manual examiner checklist only. SakshyaTrace does not run automated PIN
          guessing or lip-reading (probabilistic guesses are not admissible evidence under BSA 2023
          Sec. 63(4)).
        </p>
      </div>
    </div>
  );
}
