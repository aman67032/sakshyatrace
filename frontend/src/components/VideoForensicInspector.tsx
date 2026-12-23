"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  Eye,
  Gauge,
  MapPin,
  MicOff,
  Pause,
  Play,
  Radio,
  ScanSearch,
  Scissors,
  ShieldAlert,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  analyzePcmSamples,
  type PcmEnfAnalysis,
  type VideoContainerReport,
} from "@/lib/forensicScanner";
import {
  analyzeOpticalEnfFrames,
  crossCheckAudioOpticalEnf,
  type OpticalEnfFrameSample,
  type OpticalEnfResult,
} from "@/lib/opticalEnf";
import {
  detectAudioPrivacyWindows,
  exportSafeRedactedVideo,
  scanVideoKeyframesLocally,
  type AudioRiskWindow,
  type BlurRegion,
} from "@/lib/videoPrivacyScanner";

const VISUAL_LEAK_VECTORS = [
  {
    id: "pin",
    label: "UPI / ATM / Phone PIN",
    risk: "Hand angle, thumb travel & tap timing can narrow down PINs even when the screen is turned away.",
    fix: "Draw a blur box over keypad/hands or mute tap audio.",
  },
  {
    id: "lips",
    label: "Lip-reading & muted speech",
    risk: "Close-up mouth motion can leak spoken words or context from silent CCTV/clips.",
    fix: "Crop or draw a blur box over the lower face.",
  },
  {
    id: "pen",
    label: "Handwriting & signature",
    risk: "Pen path + scratch audio can reveal notes, cheques, or signatures written on screen.",
    fix: "Blur the writing region or mute the scratch audio window.",
  },
  {
    id: "reflection",
    label: "Screen / glasses / mirror glare",
    risk: "Reflected surfaces can expose OTPs, WhatsApp chats, bank balances, or monitors.",
    fix: "Inspect auto-flagged bright screens/glare boxes at 0.5x.",
  },
  {
    id: "docs",
    label: "IDs, QR codes & labels",
    risk: "Aadhaar/PAN cards, courier labels, license plates, and barcodes can be reconstructed.",
    fix: "Enable auto QR/OCR boxes or add a custom blur box.",
  },
  {
    id: "audio_keys",
    label: "Keystroke / call audio",
    risk: "Keyboard click timing and faint background speech can leak passwords or speaker identity.",
    fix: "Toggle Mute on auto-flagged speech & click windows.",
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
  const stages = [1 / 0.5411961, 1 / 1.306563];
  const cur = new Float32Array(input);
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
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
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
  const overlayRef = useRef<HTMLDivElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const opticalSamplesRef = useRef<OpticalEnfFrameSample[]>([]);
  const nextMarkerIdRef = useRef(1);
  const lastHudSyncRef = useRef(0);
  const drawStartRef = useRef<{ x: number; y: number } | null>(null);

  const [playing, setPlaying] = useState(false);
  const [slowMo, setSlowMo] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [opticalResult, setOpticalResult] = useState<OpticalEnfResult | null>(null);
  const [enfResult, setEnfResult] = useState<PcmEnfAnalysis | null>(null);
  const [decodingAudio, setDecodingAudio] = useState(false);
  const [markers, setMarkers] = useState<RiskMarker[]>([]);

  // Automated spatial + audio privacy scan & redaction state
  const [blurRegions, setBlurRegions] = useState<BlurRegion[]>([]);
  const [audioWindows, setAudioWindows] = useState<AudioRiskWindow[]>([]);
  const [scanningPrivacy, setScanningPrivacy] = useState(false);
  const [scanStatus, setScanStatus] = useState<string>("");
  const [scanSummary, setScanSummary] = useState<string>("");
  const [drawMode, setDrawMode] = useState(false);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [notchEnfAudio, setNotchEnfAudio] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);

  const addMarker = (vectorId: string, label: string) => {
    const sec = Number((videoRef.current?.currentTime ?? currentTime).toFixed(1));
    setMarkers((prev) => {
      if (prev.some((m) => m.vectorId === vectorId && m.sec === sec)) return prev;
      const id = `${vectorId}-${sec}-${nextMarkerIdRef.current++}`;
      return [...prev, { id, vectorId, label, sec }].sort((a, b) => a.sec - b.sec);
    });
  };

  // Decode audio track locally via Web Audio API for both ENF (50/60 Hz) AND speech/keystroke risk windows
  useEffect(() => {
    let cancelled = false;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setOpticalResult(null);
    setEnfResult(null);
    setMarkers([]);
    setBlurRegions([]);
    setAudioWindows([]);
    setScanSummary("");
    setScanStatus("");
    setExportError(null);
    opticalSamplesRef.current = [];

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

          // 1. Speech (300-3400 Hz) & Keystroke/Tap (2.5-8 kHz) windows at full sample rate
          const detectedAudio = detectAudioPrivacyWindows(ch0, sr);
          if (!cancelled) setAudioWindows(detectedAudio);

          // 2. Low-pass & decimate to ~1000 Hz for 50/100/150 vs 60/120 Hz ENF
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

  // Real 240-row CMOS rolling-shutter optical ENF sampler & live scanline HUD
  useEffect(() => {
    let rafId = 0;
    const sampleRows = 240;
    if (!sampleCanvasRef.current && typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = 48;
      c.height = sampleRows;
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
            const rowProfile = new Float32Array(sampleRows);
            let meanSum = 0;
            for (let y = 0; y < sampleRows; y++) {
              let sum = 0;
              for (let x = 0; x < samp.width; x++) {
                const idx = (y * samp.width + x) * 4;
                sum += 0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2];
              }
              const val = sum / samp.width;
              rowProfile[y] = val;
              meanSum += val;
            }
            const meanLum = meanSum / sampleRows;

            // Collect optical rolling-shutter samples while playing
            if (playing) {
              const last = opticalSamplesRef.current[opticalSamplesRef.current.length - 1];
              if (!last || vid.currentTime > last.tSec + 0.008) {
                opticalSamplesRef.current.push({ tSec: vid.currentTime, rowProfile, meanLum });
                if (opticalSamplesRef.current.length > 240) {
                  opticalSamplesRef.current.shift();
                }
              }
            }

            const now = performance.now();
            if (now - lastHudSyncRef.current >= 160) {
              lastHudSyncRef.current = now;
              setCurrentTime(vid.currentTime);
              if (opticalSamplesRef.current.length >= 12) {
                setOpticalResult(analyzeOpticalEnfFrames(opticalSamplesRef.current));
              }
            }

            // Draw live forensic scanline HUD overlay
            const w = hud.width;
            const h = hud.height;
            hCtx.clearRect(0, 0, w, h);

            const scanY = (vid.currentTime * (slowMo ? 55 : 110)) % h;
            hCtx.strokeStyle = "rgba(191, 207, 222, 0.7)";
            hCtx.lineWidth = 1.5;
            hCtx.beginPath();
            hCtx.moveTo(0, scanY);
            hCtx.lineTo(w, scanY);
            hCtx.stroke();

            // Right-edge 240-row luminance derivative profile
            const stripX = w - 64;
            hCtx.fillStyle = "rgba(8, 24, 37, 0.72)";
            hCtx.fillRect(stripX - 6, 8, 62, h - 16);
            hCtx.strokeStyle = "#e9edf2";
            hCtx.lineWidth = 1.25;
            hCtx.beginPath();
            const stride = 4;
            let firstPt = true;
            for (let y = stride; y < sampleRows - stride; y += stride) {
              const d = rowProfile[y] - 0.5 * (rowProfile[y - stride] + rowProfile[y + stride]);
              const py = 14 + (y / sampleRows) * (h - 28);
              const px = stripX + 25 + Math.max(-20, Math.min(20, d * 2.0));
              if (firstPt) {
                hCtx.moveTo(px, py);
                firstPt = false;
              } else {
                hCtx.lineTo(px, py);
              }
            }
            hCtx.stroke();
          } catch {
            // Cross-origin frame read skipped safely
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

  const handleAutoScan = async () => {
    setScanningPrivacy(true);
    setScanStatus("Starting local zero-upload frame scan…");
    setScanSummary("");
    try {
      const res = await scanVideoKeyframesLocally(videoUrl, duration, {
        runOcr: true,
        onProgress: (msg) => setScanStatus(msg),
      });
      setBlurRegions((prev) => [
        ...prev.filter((b) => b.source === "MANUAL"),
        ...res.blurRegions,
      ]);
      setScanSummary(
        `Scanned ${res.scannedKeyframes} keyframes locally: ${res.blurRegions.length} blur box${res.blurRegions.length === 1 ? "" : "es"} flagged${res.barcodeSupported ? " (QR checked)" : ""}${res.ocrChecked ? " · OCR checked" : ""}.`
      );
    } catch (err) {
      setScanSummary(err instanceof Error ? err.message : "Frame scan failed.");
    } finally {
      setScanningPrivacy(false);
      setScanStatus("");
    }
  };

  const handleExportSafeVideo = async () => {
    setExporting(true);
    setExportPct(0);
    setExportError(null);
    try {
      videoRef.current?.pause();
      const blob = await exportSafeRedactedVideo({
        videoUrl,
        blurRegions,
        audioWindows,
        gridFamilyHz: enfResult?.gridFamilyHz ?? opticalResult?.detectedGridHz ?? 50,
        notchEnfAudio,
        onProgress: (pct) => setExportPct(pct),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const base = fileName.replace(/\.[^.]+$/, "");
      a.href = url;
      a.download = `${base}_redacted_safe.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Could not export safe video.");
    } finally {
      setExporting(false);
    }
  };

  // Interactive mouse/touch custom blur-box drawing over video
  const getNormCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = getNormCoords(e);
    drawStartRef.current = p;
    setDraftBox({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawMode || !drawStartRef.current) return;
    const p = getNormCoords(e);
    const sx = drawStartRef.current.x;
    const sy = drawStartRef.current.y;
    setDraftBox({
      x: Math.min(sx, p.x),
      y: Math.min(sy, p.y),
      w: Math.abs(p.x - sx),
      h: Math.abs(p.y - sy),
    });
  };

  const onOverlayPointerUp = () => {
    if (!drawMode || !draftBox) {
      drawStartRef.current = null;
      return;
    }
    if (draftBox.w >= 0.04 && draftBox.h >= 0.04) {
      const dur = Math.max(1, duration || 10);
      setBlurRegions((prev) => [
        ...prev,
        {
          id: `manual-${Date.now()}`,
          label: "Custom Blur Box",
          source: "MANUAL",
          ...draftBox,
          startSec: 0,
          endSec: Number(dur.toFixed(1)),
          enabled: true,
          reason: "Manually drawn redaction region (applied across full clip).",
        },
      ]);
      setDrawMode(false);
    }
    drawStartRef.current = null;
    setDraftBox(null);
  };

  const gps = containerReport?.gpsCoordinates ?? null;
  const encoders = containerReport?.encoderSignatures?.join(", ") ?? "Container inspected";
  const fusedGridHz = enfResult?.gridFamilyHz ?? opticalResult?.detectedGridHz ?? null;

  const gridLabel = decodingAudio
    ? "Extracting audio track for 50/60 Hz mains hum…"
    : enfResult?.reliable
      ? enfResult.gridFamilyHz === 50
        ? `50 Hz Mains Lock (Audio ${enfResult.harmonicUsedHz} Hz · SNR ${enfResult.snrDbMedian} dB — India / Eurasia Grid)`
        : `60 Hz Mains Lock (Audio ${enfResult.harmonicUsedHz} Hz · SNR ${enfResult.snrDbMedian} dB — Americas / 60 Hz Grid)`
      : opticalResult?.detectedGridHz
        ? `${opticalResult.detectedGridHz} Hz Optical Lock (Room light ${opticalResult.detectedGridHz * 2} Hz @ ~${opticalResult.estimatedFps} fps — works even when muted)`
        : `No reliable 50/60 Hz audio hum (SNR ${enfResult?.snrDbMedian ?? 0} dB < 6.5 dB — play video for optical room-light check)`;

  // Build calibrated SVG polyline + area fill for ENF frequency curve if available
  const times = enfResult?.timesSec ?? [];
  const freqs = enfResult?.freqsHz50Scale ?? [];
  const plotLeft = 52;
  const plotRight = 552;
  const plotTop = 12;
  const plotBottom = 94;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  let svgPath = "";
  let svgAreaPath = "";
  let fMin = 49.9;
  let fMax = 50.1;
  let tMax = Math.max(duration || 1, times[times.length - 1] || 1);
  let currentHz: number | null = null;

  if (times.length >= 2) {
    const rawMin = Math.min(...freqs);
    const rawMax = Math.max(...freqs);
    fMin = Math.min(rawMin, 49.98) - 0.015;
    fMax = Math.max(rawMax, 50.02) + 0.015;
    tMax = Math.max(duration || 1, times[times.length - 1] || 1);
    const pts = times.map((t, idx) => {
      const x = plotLeft + (t / tMax) * plotW;
      const y = plotBottom - ((freqs[idx] - fMin) / Math.max(0.01, fMax - fMin)) * plotH;
      return { x, y };
    });
    svgPath = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    svgAreaPath = `M ${pts[0].x.toFixed(1)},${plotBottom} ${pts
      .map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ")} L ${pts[pts.length - 1].x.toFixed(1)},${plotBottom} Z`;

    // Nearest frequency reading to current video playhead (only inside analyzed window)
    const lastT = times[times.length - 1] ?? 0;
    if (currentTime <= lastT + 2.0) {
      let nearestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < times.length; i++) {
        const d = Math.abs(times[i] - currentTime);
        if (d < bestDist) {
          bestDist = d;
          nearestIdx = i;
        }
      }
      currentHz = freqs[nearestIdx] ?? null;
    } else {
      currentHz = null;
    }
  }

  const nominal50Y =
    plotBottom - ((50.0 - fMin) / Math.max(0.01, fMax - fMin)) * plotH;
  const playheadPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const playheadX = plotLeft + Math.min(1, Math.max(0, currentTime / Math.max(1, tMax))) * plotW;
  const lastAnalyzedSec = times.length >= 2 ? times[times.length - 1] : 0;
  const capTruncated = duration > 0 && lastAnalyzedSec > 0 && lastAnalyzedSec < duration - 5;
  const capX = plotLeft + Math.min(1, Math.max(0, lastAnalyzedSec / Math.max(1, tMax))) * plotW;

  const avCrossCheck = opticalResult
    ? crossCheckAudioOpticalEnf({
        audioGridHz: enfResult?.gridFamilyHz ?? null,
        audioSnrDb: enfResult?.snrDbMedian ?? null,
        optical: opticalResult,
      })
    : null;
  const activeBlurCount = blurRegions.filter((b) => b.enabled).length;
  const activeMuteCount = audioWindows.filter((w) => w.muteEnabled).length;
  const visibleBoxesNow = blurRegions.filter(
    (b) => currentTime >= b.startSec && currentTime <= b.endSec
  );

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4 sm:p-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] pb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-[#1a3e6f]" />
          <span className="text-xs font-semibold text-[#0f172a]">
            50/100 Hz Video Forensic &amp; Redaction HUD — {fileName}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scanningPrivacy}
            onClick={handleAutoScan}
            className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#ffffff] px-3 text-xs font-medium text-[#1a3e6f] hover:bg-[#f1f5f9] disabled:opacity-50"
          >
            <ScanSearch className="h-3.5 w-3.5" />
            {scanningPrivacy ? scanStatus || "Scanning…" : "Auto-Scan Blur & Audio"}
          </button>
          <button
            type="button"
            onClick={() => setSlowMo((s) => !s)}
            className={`pressable inline-flex min-h-[34px] items-center gap-1 rounded-md border px-2.5 text-xs font-medium ${
              slowMo
                ? "border-[#1a3e6f] bg-[#e8eff7] text-[#1a3e6f]"
                : "border-[#94a3b8] bg-[#ffffff] text-[#334155]"
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            {slowMo ? "0.5x Slow-Mo" : "1.0x"}
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#1a3e6f] px-3 text-xs font-medium text-[#ffffff] hover:bg-[#122d52]"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Pause" : "Play & scan"}
          </button>
        </div>
      </div>

      {scanSummary && (
        <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] px-3 py-2 text-xs text-[#334155]">
          {scanSummary}
        </div>
      )}

      {/* Main Viewport + Telemetry */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-2 lg:col-span-7">
          <div className="overflow-hidden rounded-md border border-[#94a3b8] bg-[#0f172a]">
            <div
              ref={overlayRef}
              onPointerDown={onOverlayPointerDown}
              onPointerMove={onOverlayPointerMove}
              onPointerUp={onOverlayPointerUp}
              onPointerCancel={onOverlayPointerUp}
              className={`relative select-none ${drawMode ? "cursor-crosshair touch-none" : ""}`}
            >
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
                className="max-h-[300px] w-full object-contain"
              />
              <canvas
                ref={hudCanvasRef}
                width={480}
                height={250}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {/* Active Spatial Blur Boxes Preview */}
              {visibleBoxesNow.map((box) => (
                <div
                  key={box.id}
                  style={{
                    left: `${(box.x * 100).toFixed(1)}%`,
                    top: `${(box.y * 100).toFixed(1)}%`,
                    width: `${(box.w * 100).toFixed(1)}%`,
                    height: `${(box.h * 100).toFixed(1)}%`,
                  }}
                  className={`pointer-events-none absolute rounded-xs border-2 ${
                    box.enabled
                      ? "border-[#991b1b] bg-[#1a3e6f]/70"
                      : "border-dashed border-[#cbd5e1]/60 bg-transparent"
                  }`}
                >
                  <span className="inline-block bg-[#0f172a]/90 px-1 py-0.5 font-mono text-[9.5px] leading-none text-[#e9edf2]">
                    {box.label}
                  </span>
                </div>
              ))}

              {/* Custom Box Being Drawn */}
              {draftBox && (
                <div
                  style={{
                    left: `${(draftBox.x * 100).toFixed(1)}%`,
                    top: `${(draftBox.y * 100).toFixed(1)}%`,
                    width: `${(draftBox.w * 100).toFixed(1)}%`,
                    height: `${(draftBox.h * 100).toFixed(1)}%`,
                  }}
                  className="pointer-events-none absolute rounded-xs border-2 border-[#cbd5e1] bg-[#cbd5e1]/25"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0f172a] px-3 py-1.5 font-mono text-[11px] text-[#e9edf2]">
              <span>
                t = {currentTime.toFixed(2)}s / {(duration || 0).toFixed(2)}s ({slowMo ? "0.5x" : "1.0x"})
              </span>
              <span className="text-[#cbd5e1]">
                240-row AC Banding: {opticalResult?.rowBandingPct.toFixed(1) ?? "0.0"}%
                {opticalResult?.detectedGridHz ? ` · ${opticalResult.detectedGridHz} Hz` : ""}
              </span>
            </div>
          </div>

          {/* Draw Custom Blur Box Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDrawMode((v) => !v)}
              className={`pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${
                drawMode
                  ? "border-[#1a3e6f] bg-[#e8eff7] text-[#1a3e6f]"
                  : "border-[#94a3b8] bg-[#ffffff] text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
              {drawMode ? "Drag on video to draw blur box…" : "Draw custom blur box"}
            </button>
            <span className="font-mono text-[11px] text-[#475569]">
              {activeBlurCount} blur box{activeBlurCount === 1 ? "" : "es"} · {activeMuteCount} muted window{activeMuteCount === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {/* Right Telemetry Column */}
        <div className="flex flex-col gap-2.5 lg:col-span-5">
          {/* 1. Location & Container Provenance */}
          <div
            className={`rounded-md border p-3 text-xs ${
              gps
                ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                : "border-[#cbd5e1] bg-[#f1f5f9] text-[#334155]"
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold text-[#0f172a]">
              <MapPin className={`h-3.5 w-3.5 ${gps ? "text-[#991b1b]" : "text-[#1a3e6f]"}`} />
              {gps ? `Embedded GPS Exposed: ${gps}` : "Container GPS Atom: Stripped / Absent"}
            </div>
            <p className="mt-1 text-[11.5px] leading-snug">
              Encoder trail: <span className="font-mono font-medium text-[#0f172a]">{encoders}</span>.{" "}
              {gps
                ? mode === "CITIZEN_PRIVACY"
                  ? "Raw GPS coordinates are inside this file. Export a safe copy below to strip all metadata."
                  : "ISO-6709 capture coordinates recovered directly from MP4 container bytes."
                : "Platform transcoder stripped street GPS; falling back to audio + optical 50/60 Hz room-light analysis."}
            </p>
          </div>

          {/* 2. Fused Audio + Optical Rolling-Shutter ENF Physics */}
          <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-3 text-xs">
            <div className="font-semibold text-[#0f172a]">Audio + Optical Room-Light Grid Signature</div>
            <p className="mt-1 text-[11.5px] leading-snug text-[#334155]">{gridLabel}</p>
            {opticalResult && (
              <p className="mt-1.5 font-mono text-[10.5px] text-[#475569] tabular-nums">
                Optical ({opticalResult.analyzedFrames} frames @ ~{opticalResult.estimatedFps} fps): 100 Hz beat{" "}
                {opticalResult.beatHz100} Hz ({opticalResult.power100Ratio}×) · 120 Hz beat{" "}
                {opticalResult.beatHz120} Hz ({opticalResult.power120Ratio}×)
              </p>
            )}
            {avCrossCheck && (
              <div
                className={`mt-2 rounded border px-2 py-1 text-[10.5px] leading-snug ${
                  avCrossCheck.verdict === "GRID_FAMILY_MISMATCH" ||
                  avCrossCheck.verdict === "TRACE_DIVERGENCE"
                    ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                    : avCrossCheck.verdict === "CONSISTENT" ||
                        avCrossCheck.verdict === "GRID_FAMILY_CONSISTENT"
                      ? "border-[#cbd5e1] bg-[#ffffff] text-[#0f172a]"
                      : "border-[#cbd5e1] bg-[#ffffff] text-[#475569]"
                }`}
              >
                <span className="font-mono font-semibold">
                  A/V ENF Cross-Check: {avCrossCheck.verdict}
                </span>{" "}
                — {avCrossCheck.explanation}
              </div>
            )}
            <p className="mt-1 text-[10.5px] leading-snug text-[#475569]">
              Honest boundary: India runs one synchronous 50 Hz grid — frequency proves indoor mains
              zone (50 vs 60 Hz) &amp; splice timing, not street-level GPS without a regional PMU/grid CSV.
            </p>
          </div>

          {/* 3. Safe Local Video Redactor Export */}
          <div className="rounded-md border border-[#94a3b8] bg-[#ffffff] p-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-[#0f172a]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#1a3e6f]" />
              {mode === "CITIZEN_PRIVACY"
                ? "Export Safe Redacted Video (Local Browser)"
                : "Sanitized Export Preview (0 uploads)"}
            </div>
            <label className="mt-2 flex items-center gap-2 text-[11.5px] text-[#334155]">
              <input
                type="checkbox"
                checked={notchEnfAudio}
                onChange={(e) => setNotchEnfAudio(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#1a3e6f]"
              />
              <span>
                Notch-filter{" "}
                <strong className="font-mono text-[#0f172a]">
                  {fusedGridHz === 60 ? "60/120/180 Hz" : "50/100/150 Hz"}
                </strong>{" "}
                hum (keeps speech audible)
              </span>
            </label>
            <button
              type="button"
              disabled={exporting || !duration}
              onClick={handleExportSafeVideo}
              className="pressable mt-2.5 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-md bg-[#1a3e6f] px-3 text-xs font-medium text-[#ffffff] hover:bg-[#122d52] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting
                ? `Rendering safe copy locally… ${exportPct}%`
                : "Download GPS-Stripped & Redacted Copy"}
            </button>
            {exportError && (
              <p className="mt-1.5 text-[11px] text-[#991b1b]">{exportError}</p>
            )}
          </div>
        </div>
      </div>

      {/* 3-Track Clickable Forensic Timeline */}
      <div className="flex flex-col gap-2 rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#334155]">
          <span>3-Track Forensic Timeline (Visual Blur · Audio Privacy · 50/60 Hz Grid)</span>
          <span className="font-mono text-[#475569]">Click any track to seek</span>
        </div>

        {/* Track 1: Visual Blur Boxes */}
        <div
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            seekTo(((e.clientX - rect.left) / Math.max(1, rect.width)) * duration);
          }}
          className="relative h-6 w-full cursor-pointer overflow-hidden rounded border border-[#cbd5e1] bg-[#ffffff]"
          title="Visual Blur Track"
        >
          <span className="pointer-events-none absolute top-1 left-2 z-10 font-mono text-[9.5px] text-[#475569]">
            BLUR
          </span>
          {duration > 0 &&
            blurRegions.map((b) => (
              <div
                key={b.id}
                style={{
                  left: `${(b.startSec / duration) * 100}%`,
                  width: `${Math.max(1.5, ((b.endSec - b.startSec) / duration) * 100)}%`,
                }}
                className={`absolute top-0 bottom-0 ${
                  b.enabled ? "bg-[#1a3e6f]/45" : "bg-[#cbd5e1]/70"
                }`}
              />
            ))}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#0f172a]"
          />
        </div>

        {/* Track 2: Audio Speech & Click Windows */}
        <div
          onClick={(e) => {
            if (!duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            seekTo(((e.clientX - rect.left) / Math.max(1, rect.width)) * duration);
          }}
          className="relative h-6 w-full cursor-pointer overflow-hidden rounded border border-[#cbd5e1] bg-[#ffffff]"
          title="Audio Speech & Click Track"
        >
          <span className="pointer-events-none absolute top-1 left-2 z-10 font-mono text-[9.5px] text-[#475569]">
            AUDIO
          </span>
          {duration > 0 &&
            audioWindows.map((w) => (
              <div
                key={w.id}
                style={{
                  left: `${(w.startSec / duration) * 100}%`,
                  width: `${Math.max(1.5, ((w.endSec - w.startSec) / duration) * 100)}%`,
                }}
                className={`absolute top-0 bottom-0 ${
                  w.muteEnabled
                    ? "bg-[#991b1b]/65"
                    : w.kind === "SPEECH"
                      ? "bg-[#0f172a]/35"
                      : "bg-[#1a3e6f]/40"
                }`}
              />
            ))}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#0f172a]"
          />
        </div>

        {/* Track 3: Live Calibrated Audio ENF Frequency Curve */}
        <div className="rounded border border-[#cbd5e1] bg-[#ffffff] p-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f172a]">
              {decodingAudio && (
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#1a3e6f]" />
              )}
              Live ENF Frequency Trace ({enfResult?.harmonicUsedHz ?? 50} Hz harmonic → 50 Hz scale)
            </span>
            {times.length >= 2 ? (
              <span className="font-mono text-[#334155] tabular-nums">
                Now:{" "}
                <strong className="text-[#1a3e6f]">
                  {currentHz !== null
                    ? `${currentHz.toFixed(4)} Hz`
                    : capTruncated
                      ? "Beyond cap"
                      : "—"}
                </strong>{" "}
                · Range {Math.min(...freqs).toFixed(3)}–{Math.max(...freqs).toFixed(3)} Hz · SNR{" "}
                {enfResult?.snrDbMedian ?? 0} dB
                {capTruncated ? ` · 0–${Math.round(lastAnalyzedSec)}s analyzed` : ""}
                {enfResult && enfResult.splices.length > 0
                  ? ` · ${enfResult.splices.length} jump${enfResult.splices.length === 1 ? "" : "s"}`
                  : ""}
              </span>
            ) : (
              <span className="font-mono text-[#475569]">
                {decodingAudio ? "Decoding PCM & running Goertzel ENF…" : "Waiting for reliable hum"}
              </span>
            )}
          </div>

          <svg
            viewBox="0 0 560 112"
            className="h-28 w-full cursor-pointer rounded bg-[#e9edf2]"
            onClick={(e) => {
              if (!duration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 560;
              const frac = Math.max(0, Math.min(1, (relX - plotLeft) / plotW));
              seekTo(Math.min(duration, frac * Math.max(duration, tMax)));
            }}
          >
            {/* Horizontal gridlines & Y-axis Hz ticks */}
            <line x1={plotLeft} y1={plotTop} x2={plotRight} y2={plotTop} stroke="#cbd5e1" strokeWidth="1" />
            <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#cbd5e1" strokeWidth="1" />
            <text x={plotLeft - 6} y={plotTop + 4} textAnchor="end" fontSize="9" fill="#475569" fontFamily="monospace">
              {fMax.toFixed(2)}
            </text>
            <text x={plotLeft - 6} y={plotBottom + 3} textAnchor="end" fontSize="9" fill="#475569" fontFamily="monospace">
              {fMin.toFixed(2)}
            </text>
            {nominal50Y >= plotTop && nominal50Y <= plotBottom && (
              <>
                <line
                  x1={plotLeft}
                  y1={nominal50Y}
                  x2={plotRight}
                  y2={nominal50Y}
                  stroke="#94a3b8"
                  strokeDasharray="4 3"
                  strokeWidth="1"
                />
                <text
                  x={plotLeft - 6}
                  y={nominal50Y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#0f172a"
                  fontWeight="600"
                  fontFamily="monospace"
                >
                  50.00
                </text>
              </>
            )}

            {svgPath ? (
              <>
                {capTruncated && (
                  <g>
                    <rect
                      x={capX}
                      y={plotTop}
                      width={Math.max(0, plotRight - capX)}
                      height={plotH}
                      fill="#cbd5e1"
                      fillOpacity="0.28"
                    />
                    <line
                      x1={capX}
                      y1={plotTop}
                      x2={capX}
                      y2={plotBottom}
                      stroke="#64748b"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={Math.min(plotRight - 6, capX + 8)}
                      y={plotTop + 14}
                      fontSize="8.5"
                      fill="#475569"
                      fontFamily="monospace"
                    >
                      {plotRight - capX > 155
                        ? `Browser PCM cap (~${Math.round(lastAnalyzedSec)}s)`
                        : "Cap"}
                    </text>
                  </g>
                )}
                <path d={svgAreaPath} fill="#0f172a" fillOpacity="0.10" />
                <polyline
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  points={svgPath}
                />
              </>
            ) : (
              <text x={(plotLeft + plotRight) / 2} y="58" textAnchor="middle" fontSize="11" fill="#475569">
                {decodingAudio
                  ? "Extracting 50/100/150 Hz frequency trace from uploaded video…"
                  : "Low/absent audio mains hum (< 6.5 dB SNR) — play video for optical check"}
              </text>
            )}

            {enfResult?.splices.map((sp) => {
              const sx = plotLeft + (sp.cutSec / Math.max(1, tMax)) * plotW;
              return (
                <g key={sp.cutSec}>
                  <line
                    x1={sx}
                    y1={plotTop}
                    x2={sx}
                    y2={plotBottom}
                    stroke="#991b1b"
                    strokeWidth="1.8"
                    strokeDasharray="3 2"
                  />
                  <text x={sx + 3} y={plotTop + 10} fontSize="8.5" fill="#991b1b" fontFamily="monospace">
                    {sp.cutSec}s
                  </text>
                </g>
              );
            })}

            {/* Playhead cursor */}
            <line
              x1={playheadX}
              y1={plotTop}
              x2={playheadX}
              y2={plotBottom}
              stroke="#1a3e6f"
              strokeWidth="2"
            />
            <text x={plotLeft} y="107" fontSize="8.5" fill="#475569" fontFamily="monospace">
              0s
            </text>
            <text x={plotRight} y="107" textAnchor="end" fontSize="8.5" fill="#475569" fontFamily="monospace">
              {Math.round(tMax)}s
            </text>
          </svg>
        </div>
      </div>

      {/* Detected Blur Boxes & Audio Mute Windows Lists */}
      {(blurRegions.length > 0 || audioWindows.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-md border border-[#cbd5e1] bg-[#ffffff] p-3">
            <div className="mb-2 text-xs font-semibold text-[#0f172a]">
              Visual Blur Regions ({blurRegions.length})
            </div>
            {blurRegions.length === 0 ? (
              <p className="text-[11px] text-[#475569]">
                No blur boxes yet. Run Auto-Scan or drag on the video to add one.
              </p>
            ) : (
              <div className="divide-y divide-[#cbd5e1]">
                {blurRegions.map((b) => (
                  <div key={b.id} className="flex items-start justify-between gap-2 py-2 text-[11px]">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={b.enabled}
                        onChange={() =>
                          setBlurRegions((prev) =>
                            prev.map((x) => (x.id === b.id ? { ...x, enabled: !x.enabled } : x))
                          )
                        }
                        className="mt-0.5 h-3.5 w-3.5 accent-[#1a3e6f]"
                      />
                      <div>
                        <button
                          type="button"
                          onClick={() => seekTo(b.startSec)}
                          className="font-semibold text-[#0f172a] hover:text-[#1a3e6f] hover:underline"
                        >
                          {b.label} ({b.startSec}s – {b.endSec}s)
                        </button>
                        <p className="text-[#475569]">{b.reason}</p>
                      </div>
                    </label>
                    <button
                      type="button"
                      aria-label={`Remove ${b.label}`}
                      onClick={() => setBlurRegions((prev) => prev.filter((x) => x.id !== b.id))}
                      className="text-[#475569] hover:text-[#991b1b]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-md border border-[#cbd5e1] bg-[#ffffff] p-3">
            <div className="mb-2 text-xs font-semibold text-[#0f172a]">
              Detected Audio Windows ({audioWindows.length})
            </div>
            {audioWindows.length === 0 ? (
              <p className="text-[11px] text-[#475569]">
                No speech or click-transient windows detected in the audio track.
              </p>
            ) : (
              <div className="divide-y divide-[#cbd5e1]">
                {audioWindows.map((w) => (
                  <div key={w.id} className="flex items-center justify-between gap-2 py-2 text-[11px]">
                    <div>
                      <button
                        type="button"
                        onClick={() => seekTo(w.startSec)}
                        className="font-semibold text-[#0f172a] hover:text-[#1a3e6f] hover:underline"
                      >
                        {w.label} ({w.startSec}s – {w.endSec}s)
                      </button>
                      <p className="text-[#475569]">{w.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAudioWindows((prev) =>
                          prev.map((x) =>
                            x.id === w.id ? { ...x, muteEnabled: !x.muteEnabled } : x
                          )
                        )
                      }
                      className={`pressable inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded border px-2 font-medium ${
                        w.muteEnabled
                          ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                          : "border-[#94a3b8] bg-[#f1f5f9] text-[#334155] hover:bg-[#e9edf2]"
                      }`}
                    >
                      {w.muteEnabled ? <MicOff className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                      {w.muteEnabled ? "Muted" : "Mute"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manual Examiner Side-Channel Checklist */}
      <div className="rounded-md border border-[#cbd5e1] bg-[#ffffff] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
            <Eye className="h-4 w-4 text-[#1a3e6f]" />
            {mode === "CITIZEN_PRIVACY"
              ? "Manual Side-Channel Checklist (Mark Extra Windows)"
              : "Side-Channel Exposure Checklist (Lead-Generation Review Only)"}
          </div>
          <span className="font-mono text-[10.5px] text-[#475569]">0 bytes sent to cloud AI</span>
        </div>

        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {VISUAL_LEAK_VECTORS.map((v) => (
            <div
              key={v.id}
              className="flex flex-col justify-between gap-1.5 rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-2.5 text-[11px]"
            >
              <div>
                <div className="font-semibold text-[#0f172a]">{v.label}</div>
                <p className="mt-0.5 leading-snug text-[#334155]">{v.risk}</p>
                {mode === "CITIZEN_PRIVACY" && (
                  <p className="mt-1 text-[10.5px] font-medium text-[#1a3e6f]">Fix: {v.fix}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => addMarker(v.id, v.label)}
                className="inline-flex min-h-[30px] w-fit items-center gap-1 rounded border border-[#94a3b8] bg-[#ffffff] px-2 font-medium text-[#334155] hover:bg-[#e9edf2] hover:text-[#0f172a]"
              >
                Mark @ {currentTime.toFixed(1)}s
              </button>
            </div>
          ))}
        </div>

        {markers.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#cbd5e1] pt-2">
            <span className="text-[11px] font-semibold text-[#0f172a]">Marked windows:</span>
            {markers.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1 rounded border border-[#1a3e6f]/30 bg-[#e8eff7] px-2 py-0.5 text-[10.5px] font-medium text-[#1a3e6f]"
              >
                <button type="button" onClick={() => seekTo(m.sec)} className="hover:underline">
                  {m.sec.toFixed(1)}s · {m.label}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${m.label} marker`}
                  onClick={() => setMarkers((prev) => prev.filter((x) => x.id !== m.id))}
                  className="text-[#1a3e6f] hover:text-[#991b1b]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
