"use client";

import React, { useMemo, useState } from "react";
import { formatMmSs, type EnfCutHighlight } from "@/lib/enfMatcher";

interface EnfMatchChartProps {
  timesSec: number[];
  extractedFreqs: number[];
  refOverlayFreqs: Array<number | null>;
  refOverlayIst: Array<string | null>;
  cuts: EnfCutHighlight[];
  harmonicUsedHz: number;
  snrDbMedian: number;
}

export function EnfMatchChart({
  timesSec,
  extractedFreqs,
  refOverlayFreqs,
  refOverlayIst,
  cuts,
  harmonicUsedHz,
  snrDbMedian,
}: EnfMatchChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 920;
  const height = 310;
  const padL = 62;
  const padR = 24;
  const padT = 32;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { minF, maxF, minT, maxT, hasRef } = useMemo(() => {
    const vals: number[] = [...extractedFreqs];
    let refFound = false;
    for (const r of refOverlayFreqs) {
      if (typeof r === "number" && Number.isFinite(r)) {
        vals.push(r);
        refFound = true;
      }
    }
    const lo = vals.length ? Math.min(...vals) : 49.9;
    const hi = vals.length ? Math.max(...vals) : 50.1;
    const span = Math.max(0.04, hi - lo);
    return {
      minF: lo - span * 0.14,
      maxF: hi + span * 0.14,
      minT: timesSec[0] ?? 0,
      maxT: Math.max((timesSec[timesSec.length - 1] ?? 1) + 1, (timesSec[0] ?? 0) + 1),
      hasRef: refFound,
    };
  }, [extractedFreqs, refOverlayFreqs, timesSec]);

  const xOf = (t: number) => padL + ((t - minT) / (maxT - minT)) * plotW;
  const yOf = (f: number) => padT + plotH - ((f - minF) / (maxF - minF)) * plotH;

  const extractedPath = useMemo(() => {
    return timesSec
      .map((t, i) => `${i === 0 ? "M" : "L"}${xOf(t).toFixed(1)},${yOf(extractedFreqs[i]).toFixed(1)}`)
      .join(" ");
  }, [timesSec, extractedFreqs, minT, maxT, minF, maxF]);

  const refPath = useMemo(() => {
    const segs: string[] = [];
    let drawing = false;
    for (let i = 0; i < timesSec.length; i++) {
      const rf = refOverlayFreqs[i];
      if (typeof rf === "number" && Number.isFinite(rf)) {
        segs.push(`${drawing ? "L" : "M"}${xOf(timesSec[i]).toFixed(1)},${yOf(rf).toFixed(1)}`);
        drawing = true;
      } else {
        drawing = false;
      }
    }
    return segs.join(" ");
  }, [timesSec, refOverlayFreqs, minT, maxT, minF, maxF]);

  const yTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count }, (_, i) => minF + ((maxF - minF) * i) / (count - 1));
  }, [minF, maxF]);

  const xTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count }, (_, i) => minT + ((maxT - minT) * i) / (count - 1));
  }, [minT, maxT]);

  const activeCutForHover = useMemo(() => {
    if (hoverIdx === null) return null;
    const t = timesSec[hoverIdx];
    return cuts.find((c) => t >= c.bandStartSec && t <= c.bandEndSec) ?? null;
  }, [hoverIdx, timesSec, cuts]);

  return (
    <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-[#0B1F3B]">
            Extracted 50 Hz Frequency Trace {hasRef ? "vs. Collapsed Indian Grid Reference" : "(Standalone Continuity Inspection)"}
          </h3>
          <p className="text-xs text-[#455972]">
            Normalized to 50 Hz scale from {harmonicUsedHz} Hz harmonic (median SNR {snrDbMedian.toFixed(1)} dB).
            {cuts.length > 0
              ? " Red shaded zones highlight sudden frequency jumps where a cut or splice occurred."
              : " Smooth curve indicates continuous power-grid capture without abrupt jumps."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#223854]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-[#0f766e]" />
            Uploaded File ENF
          </span>
          {hasRef && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-[#0B1F3B]" />
              Indian 50 Hz Reference
            </span>
          )}
          {cuts.length > 0 && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#991b1b]">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-[#991b1b] bg-[#991b1b]/20" />
              Cut / Splice Highlight ({cuts.length})
            </span>
          )}
        </div>
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[540px] select-none"
          role="img"
          aria-label="50 Hz ENF frequency match and cut highlight chart"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const frac = (relX - padL) / plotW;
            if (frac < 0 || frac > 1 || timesSec.length === 0) {
              setHoverIdx(null);
              return;
            }
            const targetT = minT + frac * (maxT - minT);
            let bestI = 0;
            let bestD = Infinity;
            for (let i = 0; i < timesSec.length; i++) {
              const d = Math.abs(timesSec[i] - targetT);
              if (d < bestD) {
                bestD = d;
                bestI = i;
              }
            }
            setHoverIdx(bestI);
          }}
        >
          {/* Plot background */}
          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            fill="#FFFFFF"
            stroke="#BFD3E6"
            strokeWidth={1}
          />

          {/* Horizontal gridlines & Y-axis labels */}
          {yTicks.map((val, i) => {
            const y = yOf(val);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  stroke="#E5EEF6"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#455972] font-mono text-[10px]"
                >
                  {val.toFixed(3)}
                </text>
              </g>
            );
          })}

          {/* Vertical gridlines & X-axis labels */}
          {xTicks.map((t, i) => {
            const x = xOf(t);
            return (
              <g key={i}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + plotH}
                  stroke="#E5EEF6"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={padT + plotH + 18}
                  textAnchor="middle"
                  className="fill-[#455972] font-mono text-[10px]"
                >
                  {formatMmSs(t)}
                </text>
              </g>
            );
          })}

          {/* Axis captions */}
          <text
            x={14}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${padT + plotH / 2})`}
            className="fill-[#223854] text-[10.5px] font-semibold"
          >
            Grid Frequency (Hz)
          </text>
          <text
            x={padL + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            className="fill-[#223854] text-[10.5px] font-semibold"
          >
            Clip Elapsed Time (MM:SS)
          </text>

          {/* Highlighted Cut / Edit Regions */}
          {cuts.map((c, idx) => {
            const x0 = Math.max(padL, xOf(c.bandStartSec));
            const x1 = Math.min(padL + plotW, xOf(c.bandEndSec));
            const cx = xOf(c.cutSec);
            const yBefore = yOf(c.beforeHz);
            const yAfter = yOf(c.afterHz);
            const labelX = cx > padL + plotW - 150 ? cx - 8 : cx + 8;
            const anchor = cx > padL + plotW - 150 ? "end" : "start";
            return (
              <g key={idx}>
                <rect
                  x={x0}
                  y={padT}
                  width={Math.max(8, x1 - x0)}
                  height={plotH}
                  fill="rgba(153, 27, 27, 0.14)"
                />
                <line
                  x1={cx}
                  y1={padT}
                  x2={cx}
                  y2={padT + plotH}
                  stroke="#991b1b"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                />
                <circle cx={cx} cy={yBefore} r={4.5} fill="#991b1b" stroke="#FFFFFF" strokeWidth={1.5} />
                <circle cx={cx} cy={yAfter} r={4.5} fill="#dc2626" stroke="#FFFFFF" strokeWidth={1.5} />
                <text
                  x={labelX}
                  y={padT + 16 + (idx % 2) * 16}
                  textAnchor={anchor}
                  className="fill-[#991b1b] font-mono text-[10.5px] font-bold"
                >
                  CUT @ {formatMmSs(c.cutSec)} (Δ{c.deltaHz.toFixed(3)} Hz)
                </text>
              </g>
            );
          })}

          {/* Collapsed Indian Reference Curve */}
          {refPath && (
            <path
              d={refPath}
              fill="none"
              stroke="#0B1F3B"
              strokeWidth={2}
              strokeDasharray="6 3"
              opacity={0.85}
            />
          )}

          {/* Uploaded File Extracted ENF Curve */}
          {extractedPath && (
            <path
              d={extractedPath}
              fill="none"
              stroke="#0f766e"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          )}

          {/* Hover cursor */}
          {hoverIdx !== null && timesSec[hoverIdx] !== undefined && (
            <g>
              <line
                x1={xOf(timesSec[hoverIdx])}
                y1={padT}
                x2={xOf(timesSec[hoverIdx])}
                y2={padT + plotH}
                stroke="#0B1F3B"
                strokeWidth={1}
                opacity={0.45}
              />
              <circle
                cx={xOf(timesSec[hoverIdx])}
                cy={yOf(extractedFreqs[hoverIdx])}
                r={4.5}
                fill={activeCutForHover ? "#991b1b" : "#0f766e"}
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            </g>
          )}
        </svg>
      </div>

      {/* Live readout bar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 font-mono text-[11px] text-[#223854] tabular-nums">
        {hoverIdx !== null && timesSec[hoverIdx] !== undefined ? (
          <>
            <span>
              t = <strong className="text-[#0B1F3B]">{formatMmSs(timesSec[hoverIdx])}</strong>
              {refOverlayIst[hoverIdx] ? ` (${refOverlayIst[hoverIdx]})` : ""}
            </span>
            <span>
              File ENF: <strong className="text-[#0f766e]">{extractedFreqs[hoverIdx].toFixed(5)} Hz</strong>
              {typeof refOverlayFreqs[hoverIdx] === "number" ? (
                <>
                  {" · "}India Ref:{" "}
                  <strong className="text-[#0B1F3B]">{refOverlayFreqs[hoverIdx]!.toFixed(5)} Hz</strong>
                </>
              ) : null}
            </span>
            {activeCutForHover ? (
              <span className="font-semibold text-[#991b1b]">
                CUT ZONE: Δ{activeCutForHover.deltaHz.toFixed(4)} Hz
              </span>
            ) : (
              <span className="text-[#455972]">Continuous region</span>
            )}
          </>
        ) : (
          <span className="text-[#455972]">
            Hover over the frequency curve to inspect per-second Hz values, matched IST time, and cut boundaries.
          </span>
        )}
      </div>
    </div>
  );
}
