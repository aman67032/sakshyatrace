/**
 * Real CMOS Rolling-Shutter Optical ENF Analyzer (100% local browser DSP).
 *
 * AC-powered indoor lamps modulate luminance at 2 * f_grid (100 Hz on a 50 Hz
 * grid like India/Eurasia, 120 Hz on a 60 Hz grid like Americas/Korea).
 * CMOS rolling-shutter cameras read rows sequentially over ~15-30 ms, aliasing
 * that high-frequency flicker into a measurable row-phase & frame-to-frame beat:
 *   f_alias = |f_light - k * fps|
 */

export interface OpticalEnfFrameSample {
  tSec: number;
  rowProfile: Float32Array;
  meanLum: number;
}

export interface OpticalEnfResult {
  analyzedFrames: number;
  estimatedFps: number;
  detectedGridHz: 50 | 60 | null;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  power100Ratio: number;
  power120Ratio: number;
  beatHz100: number;
  beatHz120: number;
  rowBandingPct: number;
  note: string;
}

/**
 * Compute normalized spatial-temporal Goertzel power at a given aliased beat
 * frequency across a sequence of vertical row means.
 */
function goertzelSeqPower(series: Float32Array, sampleRate: number, targetHz: number): number {
  const n = series.length;
  if (n < 8 || targetHz <= 0 || targetHz >= sampleRate * 0.48) return 0;
  const omega = (2 * Math.PI * targetHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += series[i];
  mean /= n;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    s0 = (series[i] - mean) * w + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
}

/** Aliased beat frequency observed when sampling `lightHz` at frame rate `fps`. */
export function aliasedBeatHz(lightHz: number, fps: number): number {
  if (fps <= 1) return 0;
  const k = Math.round(lightHz / fps);
  return Math.abs(lightHz - k * fps);
}

/**
 * Analyze collected 240-row luminance profiles captured during playback or
 * keyframe scanning to detect 100 Hz (50 Hz grid) vs 120 Hz (60 Hz grid)
 * rolling-shutter room-light flicker.
 */
export function analyzeOpticalEnfFrames(frames: OpticalEnfFrameSample[]): OpticalEnfResult {
  if (frames.length < 18) {
    return {
      analyzedFrames: frames.length,
      estimatedFps: 30,
      detectedGridHz: null,
      confidence: "LOW",
      power100Ratio: 0,
      power120Ratio: 0,
      beatHz100: 10,
      beatHz120: 0,
      rowBandingPct: 0,
      note: "Play a few seconds of video (at least ~18 frames) so rolling-shutter light flicker can be measured.",
    };
  }

  // Estimate effective capture/sample frame rate from median timestamp delta
  const dts: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i].tSec - frames[i - 1].tSec;
    if (dt > 0.005 && dt < 0.25) dts.push(dt);
  }
  dts.sort((a, b) => a - b);
  const medianDt = dts[Math.floor(dts.length / 2)] ?? 1 / 30;
  const estFps = Math.max(10, Math.min(120, 1 / medianDt));

  const rows = frames[0].rowProfile.length;
  // Build static-scene-subtracted temporal row energy to measure rolling-shutter AC banding
  let bandEnergySum = 0;
  let lumSum = 0;
  const rowDiffCount = Math.max(1, frames.length - 1);
  for (let i = 1; i < frames.length; i++) {
    const cur = frames[i].rowProfile;
    const prev = frames[i - 1].rowProfile;
    lumSum += frames[i].meanLum;
    let frameBand = 0;
    for (let y = 1; y < rows - 1; y++) {
      const dCur = cur[y] - prev[y];
      const dNbr = 0.5 * ((cur[y - 1] - prev[y - 1]) + (cur[y + 1] - prev[y + 1]));
      frameBand += Math.abs(dCur - dNbr);
    }
    bandEnergySum += frameBand / Math.max(1, rows - 2);
  }
  const avgLum = Math.max(12, lumSum / rowDiffCount);
  const rowBandingPct = Math.min(100, Number((((bandEnergySum / rowDiffCount) / avgLum) * 900).toFixed(1)));

  // Pick 6 evenly spaced horizontal rows to average spectral energy (cancels localized motion)
  const sampleRows = [0.15, 0.28, 0.42, 0.56, 0.70, 0.84].map((r) => Math.min(rows - 1, Math.floor(r * rows)));
  const beat100 = aliasedBeatHz(100, estFps);
  const beat120 = aliasedBeatHz(120, estFps);
  // If beat aliases near 0 Hz (e.g. 120 Hz @ 30fps or 100 Hz @ 25fps), evaluate low-frequency bin 0.35 Hz
  const f100 = beat100 < 0.3 ? 0.35 : Math.min(estFps * 0.45, beat100);
  const f120 = beat120 < 0.3 ? 0.35 : Math.min(estFps * 0.45, beat120);

  let p100Total = 0;
  let p120Total = 0;
  let pNoiseTotal = 0;
  const n = frames.length;
  const series = new Float32Array(n);

  for (const rIdx of sampleRows) {
    for (let i = 0; i < n; i++) {
      series[i] = frames[i].rowProfile[rIdx];
    }
    p100Total += goertzelSeqPower(series, estFps, f100);
    p120Total += goertzelSeqPower(series, estFps, f120);
    // Neutral reference frequencies away from 100/120 Hz aliases
    pNoiseTotal +=
      0.5 *
      (goertzelSeqPower(series, estFps, Math.max(1.2, estFps * 0.17)) +
        goertzelSeqPower(series, estFps, Math.max(2.1, estFps * 0.39)));
  }

  const noiseFloor = Math.max(1e-6, pNoiseTotal);
  const ratio100 = Number((p100Total / noiseFloor).toFixed(2));
  const ratio120 = Number((p120Total / noiseFloor).toFixed(2));

  let detectedGridHz: 50 | 60 | null = null;
  let confidence: OpticalEnfResult["confidence"] = "LOW";
  let note =
    "Weak optical flicker (daylight, DC-smoothed LED, or compressed stream). Rely on audio ENF if present.";

  // When both beat frequencies are clearly separated and one dominates the noise floor
  const separated = Math.abs(f100 - f120) >= 0.9;
  if (rowBandingPct >= 1.5 && separated) {
    if (ratio100 >= 2.2 && ratio100 > ratio120 * 1.45) {
      detectedGridHz = 50;
      confidence = ratio100 >= 4.0 ? "HIGH" : "MEDIUM";
      note = `Rolling-shutter flicker peaks near ${beat100.toFixed(1)} Hz alias (100 Hz light, 50 Hz grid — India/Eurasia). Proves indoor 50 Hz grid zone even if audio is muted; not street-level GPS.`;
    } else if (ratio120 >= 2.2 && ratio120 > ratio100 * 1.45) {
      detectedGridHz = 60;
      confidence = ratio120 >= 4.0 ? "HIGH" : "MEDIUM";
      note = `Rolling-shutter flicker peaks near ${beat120.toFixed(1)} Hz alias (120 Hz light, 60 Hz grid — Americas/Korea). Proves indoor 60 Hz grid zone even if audio is muted.`;
    }
  } else if (rowBandingPct >= 3.5) {
    note = `Measured ${rowBandingPct.toFixed(1)}% vertical AC banding across ${rows} rows (~${estFps.toFixed(1)} fps), but 100/120 Hz aliases overlap at this playback/frame rate.`;
  }

  return {
    analyzedFrames: frames.length,
    estimatedFps: Number(estFps.toFixed(1)),
    detectedGridHz,
    confidence,
    power100Ratio: ratio100,
    power120Ratio: ratio120,
    beatHz100: Number(beat100.toFixed(2)),
    beatHz120: Number(beat120.toFixed(2)),
    rowBandingPct,
    note,
  };
}

export interface AudioOpticalCrossCheck {
  verdict:
    | "GRID_FAMILY_MISMATCH"
    | "TRACE_DIVERGENCE"
    | "CONSISTENT"
    | "GRID_FAMILY_CONSISTENT"
    | "INCONCLUSIVE";
  correlation_r: number | null;
  audio_grid_hz: 50 | 60 | null;
  optical_grid_hz: 50 | 60 | null;
  explanation: string;
}

/**
 * Cross-check audio ENF against optical rolling-shutter flicker to flag dubbed-audio leads.
 */
export function crossCheckAudioOpticalEnf(params: {
  audioGridHz: 50 | 60 | null;
  audioSnrDb: number | null;
  optical: OpticalEnfResult;
  audioTraceHz?: number[];
  opticalTraceHz?: number[];
  minAudioSnrDb?: number;
}): AudioOpticalCrossCheck {
  const minSnr = params.minAudioSnrDb ?? 6.5;
  const optGrid = params.optical.detectedGridHz;
  const optConf = params.optical.confidence;

  if (
    !params.audioGridHz ||
    params.audioSnrDb === null ||
    params.audioSnrDb < minSnr ||
    !optGrid ||
    optConf === "LOW"
  ) {
    return {
      verdict: "INCONCLUSIVE",
      correlation_r: null,
      audio_grid_hz: params.audioGridHz,
      optical_grid_hz: optGrid,
      explanation:
        "Insufficient audio or optical ENF signal for cross-check (common outdoors, with DC-smoothed LEDs, or under heavy compression). Not proof of dubbing or authenticity.",
    };
  }

  if (params.audioGridHz !== optGrid) {
    return {
      verdict: "GRID_FAMILY_MISMATCH",
      correlation_r: null,
      audio_grid_hz: params.audioGridHz,
      optical_grid_hz: optGrid,
      explanation: `Audio hum indicates a ${params.audioGridHz} Hz grid while optical light flicker indicates a ${optGrid} Hz grid — strong candidate indicator of dubbed audio or cross-region recapture.`,
    };
  }

  const aTrace = params.audioTraceHz;
  const vTrace = params.opticalTraceHz;
  if (aTrace && vTrace) {
    const n = Math.min(aTrace.length, vTrace.length);
    if (n >= 15) {
      let meanA = 0;
      let meanV = 0;
      for (let i = 0; i < n; i++) {
        meanA += aTrace[i];
        meanV += vTrace[i];
      }
      meanA /= n;
      meanV /= n;
      let dot = 0;
      let normA = 0;
      let normV = 0;
      for (let i = 0; i < n; i++) {
        const da = aTrace[i] - meanA;
        const dv = vTrace[i] - meanV;
        dot += da * dv;
        normA += da * da;
        normV += dv * dv;
      }
      const denom = Math.sqrt(normA * normV);
      if (denom > 1e-12) {
        const r = Number((dot / denom).toFixed(4));
        if (r < 0.25) {
          return {
            verdict: "TRACE_DIVERGENCE",
            correlation_r: r,
            audio_grid_hz: params.audioGridHz,
            optical_grid_hz: optGrid,
            explanation: `Both channels match the ${params.audioGridHz} Hz grid family, but their frequency curves diverge (r = ${r.toFixed(2)}) — candidate dubbed audio recorded at a different time.`,
          };
        }
        if (r >= 0.6) {
          return {
            verdict: "CONSISTENT",
            correlation_r: r,
            audio_grid_hz: params.audioGridHz,
            optical_grid_hz: optGrid,
            explanation: `Audio and optical ENF traces correlate strongly (r = ${r.toFixed(2)}) on the ${params.audioGridHz} Hz grid — no dubbing discrepancy observed.`,
          };
        }
        return {
          verdict: "INCONCLUSIVE",
          correlation_r: r,
          audio_grid_hz: params.audioGridHz,
          optical_grid_hz: optGrid,
          explanation: `Moderate/weak correlation (r = ${r.toFixed(2)}) between audio and optical ENF — treat as inconclusive and corroborate with container/lip-sync checks.`,
        };
      }
    }
  }

  return {
    verdict: "GRID_FAMILY_CONSISTENT",
    correlation_r: null,
    audio_grid_hz: params.audioGridHz,
    optical_grid_hz: optGrid,
    explanation: `Audio and optical channels both indicate the ${params.audioGridHz} Hz grid zone; per-second optical trace alignment was not supplied.`,
  };
}
