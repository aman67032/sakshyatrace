"use client";

import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { EnfPlotData } from "@/lib/types";

export interface EnfChartHandle {
  setPlayheadSec: (sec: number | null) => void;
}

interface EnfChartProps {
  data: EnfPlotData;
  onSeekAudio?: (sec: number) => void;
  chartRef?: React.Ref<EnfChartHandle>;
}

/**
 * Ref-driven 1:1 ENF trace scrubber:
 * Pointer move/drag updates SVG attributes and badge text directly via DOM refs
 * with zero per-frame React state updates (stays inside 8ms 120Hz frame budget).
 */
export function EnfChart({ data, onSeekAudio, chartRef }: EnfChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const scrubGroupRef = useRef<SVGGElement>(null);
  const scrubLineRef = useRef<SVGLineElement>(null);
  const scrubDotRef = useRef<SVGCircleElement>(null);
  const playheadRef = useRef<SVGLineElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const width = 560;
  const height = 240;
  const padL = 48;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const stats = useMemo(() => {
    const allFreqs = [
      ...data.extracted_freqs_hz,
      ...data.pre_ref_freqs_hz,
      ...data.post_ref_freqs_hz,
    ];
    const minF = Math.min(...allFreqs) - 0.006;
    const maxF = Math.max(...allFreqs) + 0.008;
    const maxT = Math.max(data.times_sec[data.times_sec.length - 1] || 180, 180);
    return { minF, maxF, maxT };
  }, [data]);

  const toX = useCallback(
    (t: number) => padL + (t / stats.maxT) * plotW,
    [padL, plotW, stats.maxT]
  );
  const toY = useCallback(
    (f: number) => padT + (1 - (f - stats.minF) / (stats.maxF - stats.minF)) * plotH,
    [padT, plotH, stats.minF, stats.maxF]
  );

  const cutSec = data.splice_sec ?? 90;

  useImperativeHandle(
    chartRef,
    () => ({
      setPlayheadSec: (sec: number | null) => {
        const el = playheadRef.current;
        if (!el) return;
        if (sec === null || Number.isNaN(sec)) {
          el.style.opacity = "0";
          return;
        }
        const clamped = Math.max(0, Math.min(stats.maxT, sec));
        const x = toX(clamped).toFixed(1);
        el.setAttribute("x1", x);
        el.setAttribute("x2", x);
        el.style.opacity = "1";
      },
    }),
    [stats.maxT, toX]
  );

  // Reset overlay when dataset changes
  useEffect(() => {
    if (scrubGroupRef.current) scrubGroupRef.current.style.opacity = "0";
    if (playheadRef.current) playheadRef.current.style.opacity = "0";
    if (badgeRef.current) {
      badgeRef.current.textContent = "Drag or click trace to scrub audio";
      badgeRef.current.dataset.splice = "false";
    }
  }, [data]);

  const buildPath = (pts: Array<{ t: number; f: number }>) => {
    if (pts.length === 0) return "";
    return pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p.t).toFixed(1)},${toY(p.f).toFixed(1)}`)
      .join(" ");
  };

  const preAudioPts = data.times_sec
    .map((t, i) => ({ t, f: data.extracted_freqs_hz[i] }))
    .filter((p) => p.t < cutSec - 2.5);
  const postAudioPts = data.times_sec
    .map((t, i) => ({ t, f: data.extracted_freqs_hz[i] }))
    .filter((p) => p.t > cutSec + 2.5);

  const preRefPts = data.pre_ref_freqs_hz.slice(0, 86).map((f, i) => ({ t: 4 + i, f }));
  const postRefPts = data.post_ref_freqs_hz.slice(0, 82).map((f, i) => ({ t: 94 + i, f }));

  const yTicks = [stats.minF + 0.006, 50.0, stats.maxF - 0.006];
  const xTicks = [0, 30, 60, 90, 120, 150, 180].filter((t) => t <= stats.maxT);

  const findNearestAtClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || data.times_sec.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const relX = ((clientX - rect.left) / rect.width) * width;
    const tEst = Math.max(0, Math.min(stats.maxT, ((relX - padL) / plotW) * stats.maxT));
    let bestI = 0;
    let bestDist = Infinity;
    for (let i = 0; i < data.times_sec.length; i++) {
      const d = Math.abs(data.times_sec[i] - tEst);
      if (d < bestDist) {
        bestDist = d;
        bestI = i;
      }
    }
    return { t: data.times_sec[bestI], f: data.extracted_freqs_hz[bestI] };
  };

  const updateOverlay = (clientX: number, seek: boolean) => {
    const sample = findNearestAtClientX(clientX);
    if (!sample) return;
    const xStr = toX(sample.t).toFixed(1);
    const yStr = toY(sample.f).toFixed(1);
    const nearSplice = Math.abs(sample.t - cutSec) <= 3.0;
    const color = nearSplice ? "#991b1b" : "#1a3e6f";

    if (scrubGroupRef.current && scrubLineRef.current && scrubDotRef.current) {
      scrubLineRef.current.setAttribute("x1", xStr);
      scrubLineRef.current.setAttribute("x2", xStr);
      scrubLineRef.current.setAttribute("stroke", color);
      scrubDotRef.current.setAttribute("cx", xStr);
      scrubDotRef.current.setAttribute("cy", yStr);
      scrubDotRef.current.setAttribute("fill", color);
      scrubGroupRef.current.style.opacity = "1";
    }

    if (badgeRef.current) {
      badgeRef.current.textContent = `t = ${sample.t.toFixed(0)}s · ${sample.f.toFixed(4)} Hz${
        nearSplice ? " (splice)" : ""
      }`;
      badgeRef.current.dataset.splice = nearSplice ? "true" : "false";
    }

    if (seek && onSeekAudio) {
      onSeekAudio(sample.t);
    }
  };

  const hideOverlay = () => {
    if (draggingRef.current) return;
    if (scrubGroupRef.current) scrubGroupRef.current.style.opacity = "0";
    if (badgeRef.current) {
      badgeRef.current.textContent = "Drag or click trace to scrub audio";
      badgeRef.current.dataset.splice = "false";
    }
  };

  return (
    <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-3">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#0B1F3B]">
            50 Hz ENF frequency match and splice trace ({data.harmonic_used_hz ?? 100} Hz harmonic)
          </h4>
          <p className="text-[11px] text-[#223854] tabular-nums">
            {data.source_dataset} · Pearson r ={" "}
            <span className="font-mono font-semibold text-[#0B1F3B]">
              {data.correlation_r?.toFixed(4) ?? "n/a"}
            </span>{" "}
            · SNR {data.call_snr_db?.toFixed(1) ?? "n/a"} dB
          </p>
        </div>
        <div
          ref={badgeRef}
          data-splice="false"
          className="rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 font-mono text-[11px] text-[#223854] tabular-nums data-[splice=true]:border-[#991b1b]/40 data-[splice=true]:bg-[#fef2f2] data-[splice=true]:font-semibold data-[splice=true]:text-[#991b1b]"
        >
          Drag or click trace to scrub audio
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full touch-none select-none cursor-crosshair"
        role="img"
        aria-label="50 Hz ENF frequency trace overlaid on mains reference showing splice jump. Drag or click to scrub audio."
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateOverlay(e.clientX, true);
        }}
        onPointerMove={(e) => {
          updateOverlay(e.clientX, draggingRef.current);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          hideOverlay();
        }}
        onPointerLeave={hideOverlay}
      >
        {yTicks.map((f, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              x2={width - padR}
              y1={toY(f)}
              y2={toY(f)}
              stroke="#f1f5f9"
              strokeWidth={1}
            />
            <text
              x={padL - 6}
              y={toY(f) + 3}
              textAnchor="end"
              fontSize={9.5}
              fill="#475569"
              className="font-mono tabular-nums"
            >
              {f.toFixed(2)}
            </text>
          </g>
        ))}

        {xTicks.map((t) => (
          <g key={t}>
            <line
              x1={toX(t)}
              x2={toX(t)}
              y1={padT}
              y2={height - padB}
              stroke="#f1f5f9"
              strokeWidth={1}
            />
            <text
              x={toX(t)}
              y={height - 10}
              textAnchor="middle"
              fontSize={9.5}
              fill="#475569"
              className="font-mono tabular-nums"
            >
              {t}s
            </text>
          </g>
        ))}

        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth={1}
        />

        <path
          d={buildPath(preRefPts)}
          fill="none"
          stroke="#94a3b8"
          strokeWidth={2}
          strokeDasharray="4 3"
        />
        <path
          d={buildPath(postRefPts)}
          fill="none"
          stroke="#94a3b8"
          strokeWidth={2}
          strokeDasharray="4 3"
        />

        <path d={buildPath(preAudioPts)} fill="none" stroke="#0f172a" strokeWidth={2.2} />
        <path d={buildPath(postAudioPts)} fill="none" stroke="#991b1b" strokeWidth={2.2} />

        <line
          x1={toX(cutSec)}
          x2={toX(cutSec)}
          y1={padT}
          y2={height - padB}
          stroke="#991b1b"
          strokeWidth={1.6}
          strokeDasharray="3 3"
        />
        <text
          x={toX(cutSec) + 6}
          y={height - padB - 9}
          fontSize={10}
          fontWeight="600"
          fill="#991b1b"
        >
          Splice at {cutSec.toFixed(1)}s
        </text>

        {/* Audio Playhead Line (ref-driven) */}
        <line
          ref={playheadRef}
          x1={padL}
          x2={padL}
          y1={padT}
          y2={height - padB}
          stroke="#1a3e6f"
          strokeWidth={1.75}
          style={{ opacity: 0, pointerEvents: "none" }}
        />

        {/* Pointer Hover / Scrub Hairline & Dot (ref-driven) */}
        <g ref={scrubGroupRef} style={{ opacity: 0, pointerEvents: "none" }}>
          <line
            ref={scrubLineRef}
            x1={padL}
            x2={padL}
            y1={padT}
            y2={height - padB}
            stroke="#1a3e6f"
            strokeWidth={1.2}
            strokeOpacity={0.65}
          />
          <circle
            ref={scrubDotRef}
            cx={padL}
            cy={padT}
            r={4}
            fill="#1a3e6f"
            stroke="#ffffff"
            strokeWidth={1.5}
          />
        </g>
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#223854]">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#94a3b8]" />
          Mains reference (003_ref.wav)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-[#0f172a]" />
          Audio pre-splice (003.wav)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-[#991b1b]" />
          Post-splice jump
        </span>
      </div>
    </div>
  );
}
