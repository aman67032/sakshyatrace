import { analyzePcmSamples, type PcmEnfAnalysis } from "@/lib/forensicScanner";

export interface CollapsedIndiaRef {
  start_ist: string;
  end_ist: string;
  total_seconds: number;
  total_minutes: number;
  overlap_pearson_r: number;
  median_snr_db: number;
  mean_freq_hz: number;
  min_freq_hz: number;
  max_freq_hz: number;
  freqs: number[];
  snr: number[];
}

export interface EnfSegmentMatch {
  label: string;
  clipStartSec: number;
  clipEndSec: number;
  matched: boolean;
  matchedIst: string | null;
  offsetSec: number | null;
  correlationR: number;
  zScore: number | null;
  rmseMhz: number | null;
  meanOffsetMhz: number | null;
}

export interface EnfCutHighlight {
  cutSec: number;
  deltaHz: number;
  beforeHz: number;
  afterHz: number;
  bandStartSec: number;
  bandEndSec: number;
  reason: string;
}

export interface EnfLabAnalysisResult {
  fileName: string;
  fileSizeBytes: number;
  durationSec: number;
  enf: PcmEnfAnalysis;
  primaryMatch: EnfSegmentMatch | null;
  segmentMatches: EnfSegmentMatch[];
  clockJumpSec: number | null;
  cuts: EnfCutHighlight[];
  refOverlayFreqs: Array<number | null>;
  refOverlayIst: Array<string | null>;
  verdict: "MATCHED_CLEAN" | "MATCHED_EDITED" | "EDITED_UNMATCHED" | "CLEAN_UNMATCHED" | "LOW_SNR";
  verdictHeadline: string;
  verdictDetail: string;
}

/** 4th-order Butterworth low-pass at 260 Hz so 50/100/150/200 Hz harmonics pass cleanly before decimation. */
export function lowPass260Hz(input: Float32Array, sr: number): Float32Array {
  if (sr <= 600) return input;
  const fc = 260;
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
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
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

/** Decode any browser-supported audio or video file into decimated ~1000 Hz mono PCM for ENF extraction. */
export async function decodeMediaForEnf(
  bytes: Uint8Array
): Promise<{ samples: Float32Array; sampleRate: number; durationSec: number }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const audioBuf = await ctx.decodeAudioData(copy);
    const sr = audioBuf.sampleRate;
    const durationSec = audioBuf.duration;
    // Mix down to mono
    const len = audioBuf.length;
    const mono = new Float32Array(len);
    const nCh = audioBuf.numberOfChannels;
    for (let c = 0; c < nCh; c++) {
      const ch = audioBuf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        mono[i] += ch[i] / nCh;
      }
    }
    const decim = sr > 2000 ? Math.max(1, Math.floor(sr / 1000)) : 1;
    const filtered = decim > 1 ? lowPass260Hz(mono, sr) : mono;
    const out = new Float32Array(Math.floor(filtered.length / decim));
    for (let i = 0; i < out.length; i++) {
      out[i] = filtered[i * decim];
    }
    return { samples: out, sampleRate: sr / decim, durationSec };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function formatIstFromOffset(startIso: string, offsetSec: number): string {
  const baseMs = Date.parse(startIso);
  if (!Number.isFinite(baseMs)) return `+${Math.round(offsetSec)}s`;
  const target = new Date(baseMs + offsetSec * 1000);
  return (
    target.toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }) + " IST"
  );
}

export function formatMmSs(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

const MIN_MATCH_SAMPLES = 30; // forensic 30s minimum to prevent chance matches on short clips
const MAX_MEAN_OFFSET_HZ = 0.010; // 10 mHz physical overlap ceiling
const MAX_RMSE_HZ = 0.012; // 12 mHz RMS frequency error ceiling
const MIN_STD_RATIO = 0.60; // swing amplitude must be within 0.60x..1.65x of reference
const MAX_STD_RATIO = 1.65;
const MIN_Z_SCORE = 2.2;

function slideMatchSegment(
  label: string,
  timesSec: number[],
  freqs: number[],
  startIdx: number,
  endIdx: number,
  ref: CollapsedIndiaRef,
  minCorrR = 0.78
): EnfSegmentMatch {
  const seg = freqs.slice(startIdx, endIdx);
  const m = seg.length;
  const clipStartSec = timesSec[startIdx] ?? startIdx;
  const clipEndSec = timesSec[Math.max(startIdx, endIdx - 1)] ?? endIdx;

  if (m < MIN_MATCH_SAMPLES || ref.freqs.length < m) {
    return {
      label,
      clipStartSec,
      clipEndSec,
      matched: false,
      matchedIst: null,
      offsetSec: null,
      correlationR: 0,
      zScore: null,
      rmseMhz: null,
      meanOffsetMhz: null,
    };
  }

  let meanS = 0;
  for (let i = 0; i < m; i++) meanS += seg[i];
  meanS /= m;
  const segC = new Float64Array(m);
  let normS = 0;
  for (let i = 0; i < m; i++) {
    segC[i] = seg[i] - meanS;
    normS += segC[i] * segC[i];
  }
  normS = Math.sqrt(normS);
  if (normS < 1e-9) {
    return {
      label,
      clipStartSec,
      clipEndSec,
      matched: false,
      matchedIst: null,
      offsetSec: null,
      correlationR: 0,
      zScore: null,
      rmseMhz: null,
      meanOffsetMhz: null,
    };
  }

  let bestPhysicalR = -1;
  let bestPhysicalIdx = -1;
  let bestPhysicalRmse = 0;
  let bestPhysicalMeanDiff = 0;

  let bestAnyR = -1;
  let bestAnyIdx = 0;
  let bestAnyRmse = 0;
  let bestAnyMeanDiff = 0;

  const allR: Array<{ idx: number; r: number }> = [];
  const maxIdx = ref.freqs.length - m;
  for (let idx = 0; idx <= maxIdx; idx++) {
    let meanW = 0;
    for (let j = 0; j < m; j++) meanW += ref.freqs[idx + j];
    meanW /= m;
    let dot = 0;
    let normW = 0;
    let sqErr = 0;
    for (let j = 0; j < m; j++) {
      const refVal = ref.freqs[idx + j];
      const dw = refVal - meanW;
      dot += segC[j] * dw;
      normW += dw * dw;
      const diff = seg[j] - refVal;
      sqErr += diff * diff;
    }
    normW = Math.sqrt(normW);
    if (normW < 1e-9) continue;
    const r = dot / (normS * normW);
    const meanDiff = Math.abs(meanS - meanW);
    const rmse = Math.sqrt(sqErr / m);
    const stdRatio = normS / normW;
    allR.push({ idx, r });

    if (r > bestAnyR) {
      bestAnyR = r;
      bestAnyIdx = idx;
      bestAnyRmse = rmse;
      bestAnyMeanDiff = meanDiff;
    }

    if (
      meanDiff <= MAX_MEAN_OFFSET_HZ &&
      rmse <= MAX_RMSE_HZ &&
      stdRatio >= MIN_STD_RATIO &&
      stdRatio <= MAX_STD_RATIO &&
      r > bestPhysicalR
    ) {
      bestPhysicalR = r;
      bestPhysicalIdx = idx;
      bestPhysicalRmse = rmse;
      bestPhysicalMeanDiff = meanDiff;
    }
  }

  const hasPhysicalCandidate = bestPhysicalIdx >= 0;
  const chosenIdx = hasPhysicalCandidate ? bestPhysicalIdx : bestAnyIdx;
  const chosenR = hasPhysicalCandidate ? bestPhysicalR : bestAnyR;
  const chosenRmse = hasPhysicalCandidate ? bestPhysicalRmse : bestAnyRmse;
  const chosenMeanDiff = hasPhysicalCandidate ? bestPhysicalMeanDiff : bestAnyMeanDiff;

  // Exclude windows overlapping the chosen peak (±m) so long clips don't dilute their own z-score
  const bgR = allR.filter((item) => Math.abs(item.idx - chosenIdx) >= m).map((item) => item.r);
  let zScore: number | null = null;
  if (bgR.length >= 10) {
    const meanR = bgR.reduce((a, b) => a + b, 0) / bgR.length;
    const variance = bgR.reduce((a, b) => a + (b - meanR) * (b - meanR), 0) / bgR.length;
    const sd = Math.sqrt(variance);
    if (sd > 1e-9) zScore = Number(((chosenR - meanR) / sd).toFixed(2));
  }

  const rmseMhz = Number((chosenRmse * 1000).toFixed(2));
  const meanOffsetMhz = Number((chosenMeanDiff * 1000).toFixed(2));
  const roundedR = Number(chosenR.toFixed(4));
  const ultraTightPhysical = bestPhysicalR >= 0.90 && bestPhysicalRmse <= 0.012;
  const isMatched =
    hasPhysicalCandidate &&
    bestPhysicalR >= minCorrR &&
    (zScore === null || zScore >= MIN_Z_SCORE || ultraTightPhysical);

  if (!isMatched) {
    return {
      label,
      clipStartSec,
      clipEndSec,
      matched: false,
      matchedIst: null,
      offsetSec: null,
      correlationR: roundedR,
      zScore,
      rmseMhz,
      meanOffsetMhz,
    };
  }

  const clipZeroOffset = Math.max(0, bestPhysicalIdx - Math.round(clipStartSec));
  return {
    label,
    clipStartSec,
    clipEndSec,
    matched: true,
    matchedIst: formatIstFromOffset(ref.start_ist, clipZeroOffset),
    offsetSec: bestPhysicalIdx,
    correlationR: roundedR,
    zScore,
    rmseMhz,
    meanOffsetMhz,
  };
}

/** Run full browser-local ENF extraction, splice/cut detection, and collapsed Indian 50 Hz reference matching. */
export async function analyzeAndMatchAgainstIndiaRef(
  file: File,
  ref: CollapsedIndiaRef
): Promise<EnfLabAnalysisResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { samples, sampleRate, durationSec } = await decodeMediaForEnf(bytes);
  const enf = analyzePcmSamples(samples, sampleRate);

  const cuts: EnfCutHighlight[] = enf.splices.map((sp) => ({
    cutSec: sp.cutSec,
    deltaHz: sp.deltaHz,
    beforeHz: sp.beforeHz,
    afterHz: sp.afterHz,
    bandStartSec: Math.max(0, Number((sp.cutSec - 3.5).toFixed(1))),
    bandEndSec: Math.min(durationSec, Number((sp.cutSec + 3.5).toFixed(1))),
    reason: `Sudden ${enf.gridFamilyHz ?? 50} Hz grid jump of ${sp.deltaHz.toFixed(4)} Hz (${sp.beforeHz.toFixed(4)} → ${sp.afterHz.toFixed(4)} Hz) near ${formatMmSs(sp.cutSec)}.`,
  }));

  const refOverlayFreqs: Array<number | null> = enf.timesSec.map(() => null);
  const refOverlayIst: Array<string | null> = enf.timesSec.map(() => null);

  if (!enf.reliable) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      durationSec,
      enf,
      primaryMatch: null,
      segmentMatches: [],
      clockJumpSec: null,
      cuts: [],
      refOverlayFreqs,
      refOverlayIst,
      verdict: "LOW_SNR",
      verdictHeadline: "Inconclusive — Background 50 Hz Grid Hum Too Weak",
      verdictDetail: `Median ENF SNR is ${enf.snrDbMedian.toFixed(1)} dB (< 6.5 dB floor). Outdoor recordings, heavy voice compression, or battery-only environments often lack indoor AC mains hum.`,
    };
  }

  const n = enf.freqsHz50Scale.length;
  const segmentMatches: EnfSegmentMatch[] = [];
  let primaryMatch: EnfSegmentMatch | null = null;
  let clockJumpSec: number | null = null;

  if (enf.gridFamilyHz === 50 && n >= 16) {
    if (cuts.length > 0) {
      // Match segments before and after each detected cut
      const cutIndices = cuts.map((c) => {
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < enf.timesSec.length; i++) {
          const d = Math.abs(enf.timesSec[i] - c.cutSec);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        return best;
      });
      const bounds = [2, ...cutIndices, n - 2];
      for (let b = 0; b < bounds.length - 1; b++) {
        const s0 = b === 0 ? bounds[b] : Math.min(n - 2, bounds[b] + 4);
        const s1 = b === bounds.length - 2 ? bounds[b + 1] : Math.max(s0, bounds[b + 1] - 4);
        const segM = slideMatchSegment(`Segment ${b + 1}`, enf.timesSec, enf.freqsHz50Scale, s0, s1, ref, 0.75);
        segmentMatches.push(segM);
        if (segM.matched && segM.offsetSec !== null) {
          if (!primaryMatch || segM.correlationR > primaryMatch.correlationR) {
            primaryMatch = segM;
          }
          for (let i = s0; i < s1; i++) {
            const refIdx = segM.offsetSec + (i - s0);
            if (refIdx >= 0 && refIdx < ref.freqs.length) {
              refOverlayFreqs[i] = ref.freqs[refIdx];
              refOverlayIst[i] = formatIstFromOffset(ref.start_ist, refIdx);
            }
          }
        }
      }
      if (
        segmentMatches.length >= 2 &&
        segmentMatches[0].matched &&
        segmentMatches[1].matched &&
        segmentMatches[0].offsetSec !== null &&
        segmentMatches[1].offsetSec !== null
      ) {
        const expectedDelta = segmentMatches[1].clipStartSec - segmentMatches[0].clipStartSec;
        const actualRefDelta = segmentMatches[1].offsetSec - segmentMatches[0].offsetSec;
        const jump = Math.round(actualRefDelta - expectedDelta);
        if (Math.abs(jump) >= 5) {
          clockJumpSec = jump;
        }
      }
    } else {
      const whole = slideMatchSegment("Full Recording", enf.timesSec, enf.freqsHz50Scale, 2, n - 2, ref, 0.78);
      segmentMatches.push(whole);
      if (whole.matched && whole.offsetSec !== null) {
        primaryMatch = whole;
        for (let i = 0; i < n; i++) {
          const refIdx = whole.offsetSec + (i - 2);
          if (refIdx >= 0 && refIdx < ref.freqs.length) {
            refOverlayFreqs[i] = ref.freqs[refIdx];
            refOverlayIst[i] = formatIstFromOffset(ref.start_ist, refIdx);
          }
        }
      }
    }
  }

  const hasCuts = cuts.length > 0;
  const isMatched = Boolean(primaryMatch?.matched);

  if (isMatched && hasCuts) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      durationSec,
      enf,
      primaryMatch,
      segmentMatches,
      clockJumpSec,
      cuts,
      refOverlayFreqs,
      refOverlayIst,
      verdict: "MATCHED_EDITED",
      verdictHeadline: `Matched Indian 50 Hz Grid (${primaryMatch!.matchedIst}) — ${cuts.length} Cut / Splice ${cuts.length === 1 ? "Discontinuity" : "Discontinuities"} Flagged`,
      verdictDetail: `Recording aligns with the 22 Dec 2026 Indian grid reference (r = ${primaryMatch!.correlationR}, z = ${primaryMatch!.zScore ?? "n/a"}), and shows a sudden frequency break at ${cuts.map((c) => formatMmSs(c.cutSec)).join(", ")} highlighted in red below.`,
    };
  }

  if (isMatched && !hasCuts) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      durationSec,
      enf,
      primaryMatch,
      segmentMatches,
      clockJumpSec,
      cuts,
      refOverlayFreqs,
      refOverlayIst,
      verdict: "MATCHED_CLEAN",
      verdictHeadline: `Matched Indian 50 Hz Grid at ${primaryMatch!.matchedIst} — Continuous Trace (0 Cuts)`,
      verdictDetail: `Strong alignment with the collapsed 3-phone Indian 50 Hz reference (Pearson r = ${primaryMatch!.correlationR}, RMSE = ${primaryMatch!.rmseMhz} mHz, ${enf.harmonicUsedHz} Hz harmonic, SNR ${enf.snrDbMedian.toFixed(1)} dB) with no abrupt frequency breaks.`,
    };
  }

  if (!isMatched && hasCuts) {
    const topSeg = segmentMatches[0];
    const reasonClause =
      topSeg?.rmseMhz !== null && topSeg?.rmseMhz !== undefined
        ? ` (best candidate RMSE ${topSeg.rmseMhz} mHz, offset ${topSeg.meanOffsetMhz ?? "?"} mHz, r = ${topSeg.correlationR}, z = ${topSeg.zScore ?? "n/a"})`
        : "";
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      durationSec,
      enf,
      primaryMatch: topSeg ?? null,
      segmentMatches,
      clockJumpSec,
      cuts,
      refOverlayFreqs,
      refOverlayIst,
      verdict: "EDITED_UNMATCHED",
      verdictHeadline: `${cuts.length} Sudden Frequency Cut${cuts.length === 1 ? "" : "s"} Detected (${cuts.map((c) => formatMmSs(c.cutSec)).join(", ")}) — Outside 22 Dec Reference Window`,
      verdictDetail: `The clip's 50 Hz values do not overlap the 22 Dec 2026 14:50–16:36 IST reference archive${reasonClause}, so no timestamp lock is claimed. However, its internal ${enf.harmonicUsedHz} Hz mains trace has an abrupt frequency jump highlighted in red below — a strong candidate indicator of editing, splicing, or a recording pause.`,
    };
  }

  const topSeg = segmentMatches[0];
  const shortClipNote =
    enf.freqsHz50Scale.length - 4 < MIN_MATCH_SAMPLES
      ? ` Clip is shorter than ${MIN_MATCH_SAMPLES}s, so blind timestamp matching against a 105.75-min archive is suppressed to prevent chance alignments.`
      : "";
  const cleanReason =
    topSeg?.rmseMhz !== null && topSeg?.rmseMhz !== undefined
      ? ` Best candidate had RMSE ${topSeg.rmseMhz} mHz (offset ${topSeg.meanOffsetMhz ?? "?"} mHz), r = ${topSeg.correlationR}, z = ${topSeg.zScore ?? "n/a"}.`
      : shortClipNote;
  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    durationSec,
    enf,
    primaryMatch: topSeg ?? null,
    segmentMatches,
    clockJumpSec,
    cuts,
    refOverlayFreqs,
    refOverlayIst,
    verdict: "CLEAN_UNMATCHED",
    verdictHeadline: `Continuous ${enf.gridFamilyHz ?? 50} Hz Grid Hum Detected — Outside 22 Dec Reference Window`,
    verdictDetail: `Extracted a clean ${enf.harmonicUsedHz} Hz harmonic trace (median SNR ${enf.snrDbMedian.toFixed(1)} dB) with 0 frequency cuts. No window in the 22 Dec 2026 14:50–16:36 IST archive met the physical Hz overlap + amplitude + correlation + uniqueness gate.${cleanReason}`,
  };
}
