/**
 * Local Zero-Upload Video Privacy & Redaction Scanner + Safe Exporter.
 *
 * Detects:
 *  - Audio speech / voice-activity windows (300-3,400 Hz band energy)
 *  - Audio keystroke / keypad click bursts (2.5-8.0 kHz transient crest factor)
 *  - Visual backlit monitor / phone screen rectangles
 *  - Visual QR / barcode bounding boxes (via browser BarcodeDetector when available)
 *  - Visual sensitive digits/text (OTP, PIN, Aadhaar, phone, UTR, Rs/INR) via local Tesseract WASM
 *  - Visual specular glare clusters (glasses/screen reflections)
 *
 * Exports a sanitized local video via Canvas blur/pixelation + Web Audio
 * cascaded 50/100/150 Hz (or 60/120/180 Hz) notch filters + window muting + MediaRecorder.
 * Because canvas re-encoding produces a fresh container, 100% of embedded MP4 GPS/encoder
 * atoms are stripped automatically with zero bytes uploaded.
 */

import { runLocalOcrOnImage } from "@/lib/ocrScanner";

export interface BlurRegion {
  id: string;
  label: string;
  source: "AUTO_SCREEN" | "AUTO_QR" | "AUTO_OCR" | "AUTO_GLARE" | "MANUAL";
  /** Normalized coordinates [0..1] relative to video frame */
  x: number;
  y: number;
  w: number;
  h: number;
  startSec: number;
  endSec: number;
  enabled: boolean;
  reason: string;
}

export interface AudioRiskWindow {
  id: string;
  kind: "SPEECH" | "KEYSTROKES" | "ENF_HUM";
  startSec: number;
  endSec: number;
  muteEnabled: boolean;
  label: string;
  reason: string;
}

export interface VideoPrivacyScanResult {
  blurRegions: BlurRegion[];
  audioWindows: AudioRiskWindow[];
  scannedKeyframes: number;
  barcodeSupported: boolean;
  ocrChecked: boolean;
}

/**
 * Simple 2nd-order biquad bandpass/highpass helper for local audio risk DSP.
 */
function biquadFilter(
  input: Float32Array,
  sampleRate: number,
  type: "bandpass" | "highpass",
  freqHz: number,
  q: number
): Float32Array {
  const omega = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const sn = Math.sin(omega);
  const cs = Math.cos(omega);
  const alpha = sn / (2 * q);

  let b0 = 0, b1 = 0, b2 = 0;
  if (type === "bandpass") {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  } else {
    b0 = (1 + cs) / 2;
    b1 = -(1 + cs);
    b2 = (1 + cs) / 2;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cs;
  const a2 = 1 - alpha;

  const out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 / a0) * x0 + (b1 / a0) * x1 + (b2 / a0) * x2 - (a1 / a0) * y1 - (a2 / a0) * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  return out;
}

/**
 * Analyze mono PCM audio for human speech windows (300-3,400 Hz) and
 * keystroke/keypad click impulse bursts (2.5-8.0 kHz high crest factor).
 */
export function detectAudioPrivacyWindows(
  samples: Float32Array,
  sampleRate: number
): AudioRiskWindow[] {
  const windows: AudioRiskWindow[] = [];
  if (samples.length < sampleRate * 0.5 || sampleRate < 8000) return windows;

  const speechBand = biquadFilter(samples, sampleRate, "bandpass", 1100, 0.7);
  const clickBand = biquadFilter(samples, sampleRate, "highpass", 2500, 0.707);

  const frameSec = 0.25;
  const frameLen = Math.max(1, Math.floor(sampleRate * frameSec));
  const numFrames = Math.floor(samples.length / frameLen);
  if (numFrames < 2) return windows;

  const speechRms = new Float32Array(numFrames);
  const clickPeakToRms = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * frameLen;
    let sSum = 0;
    let cSum = 0;
    let cPeak = 0;
    for (let i = 0; i < frameLen; i++) {
      const sv = speechBand[start + i];
      const cv = clickBand[start + i];
      sSum += sv * sv;
      cSum += cv * cv;
      const acv = Math.abs(cv);
      if (acv > cPeak) cPeak = acv;
    }
    speechRms[f] = Math.sqrt(sSum / frameLen);
    const cRms = Math.sqrt(cSum / frameLen) + 1e-6;
    clickPeakToRms[f] = cPeak / cRms;
  }

  const sortedSpeech = Array.from(speechRms).sort((a, b) => a - b);
  const speechNoise = sortedSpeech[Math.floor(sortedSpeech.length * 0.2)] ?? 0.002;
  const speechThresh = Math.max(0.014, speechNoise * 2.8);

  // Build contiguous speech segments
  let spStart: number | null = null;
  let spIdx = 1;
  for (let f = 0; f < numFrames; f++) {
    const active = speechRms[f] >= speechThresh;
    if (active && spStart === null) {
      spStart = f * frameSec;
    } else if ((!active || f === numFrames - 1) && spStart !== null) {
      const end = (active ? f + 1 : f) * frameSec;
      if (end - spStart >= 0.5) {
        windows.push({
          id: `aud-sp-${spIdx++}`,
          kind: "SPEECH",
          startSec: Number(spStart.toFixed(1)),
          endSec: Number(end.toFixed(1)),
          muteEnabled: false,
          label: "Speech / Voice",
          reason: "Voice-band energy (300–3,400 Hz) detected. Review for spoken UPI, OTP, names, or phone numbers.",
        });
      }
      spStart = null;
    }
  }

  // Build contiguous keystroke / keypad click burst segments
  let ckStart: number | null = null;
  let ckIdx = 1;
  for (let f = 0; f < numFrames; f++) {
    const impulsive = clickPeakToRms[f] >= 9.5 && speechRms[f] >= 0.005;
    if (impulsive && ckStart === null) {
      ckStart = f * frameSec;
    } else if ((!impulsive || f === numFrames - 1) && ckStart !== null) {
      const end = (impulsive ? f + 1 : f) * frameSec;
      windows.push({
        id: `aud-ck-${ckIdx++}`,
        kind: "KEYSTROKES",
        startSec: Number(Math.max(0, ckStart - 0.1).toFixed(1)),
        endSec: Number((end + 0.15).toFixed(1)),
        muteEnabled: false,
        label: "Click / Tap Transient",
        reason: "Sharp high-frequency transient (2.5+ kHz). Could be keyboard typing, keypad tap, or pen scratch.",
      });
      ckStart = null;
    }
  }

  return windows;
}

/**
 * Lightweight local detector for backlit bright rectangular regions (laptop/phone screens)
 * and intense specular glare spots inside an RGBA ImageData buffer.
 */
function detectScreensAndGlare(
  img: ImageData,
  tSec: number,
  windowStepSec: number
): BlurRegion[] {
  const { width: w, height: h, data } = img;
  const gridX = 16;
  const gridY = 12;
  const cellW = w / gridX;
  const cellH = h / gridY;

  const cellLum = new Float32Array(gridX * gridY);
  const cellSat = new Float32Array(gridX * gridY);

  let totalLum = 0;
  for (let gy = 0; gy < gridY; gy++) {
    for (let gx = 0; gx < gridX; gx++) {
      let lSum = 0;
      let satSum = 0;
      let count = 0;
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.min(w, Math.floor((gx + 1) * cellW));
      const y1 = Math.min(h, Math.floor((gy + 1) * cellH));
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * w + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = lum > 240 ? 1 : 0;
          lSum += lum;
          satSum += sat;
          count++;
        }
      }
      const idx = gy * gridX + gx;
      const mean = count ? lSum / count : 0;
      cellLum[idx] = mean;
      cellSat[idx] = count ? satSum / count : 0;
      totalLum += mean;
    }
  }

  const avgLum = totalLum / (gridX * gridY);
  const brightThresh = Math.max(155, avgLum * 1.48);
  const visited = new Uint8Array(gridX * gridY);
  const results: BlurRegion[] = [];

  for (let gy = 0; gy < gridY; gy++) {
    for (let gx = 0; gx < gridX; gx++) {
      const startIdx = gy * gridX + gx;
      if (visited[startIdx] || cellLum[startIdx] < brightThresh) continue;

      // BFS flood-fill connected bright cells
      const queue = [startIdx];
      visited[startIdx] = 1;
      let minX = gx, maxX = gx, minY = gy, maxY = gy;
      let size = 0;
      let satAvg = 0;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % gridX;
        const cy = Math.floor(cur / gridX);
        size++;
        satAvg += cellSat[cur];
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbrs = [
          [cx - 1, cy],
          [cx + 1, cy],
          [cx, cy - 1],
          [cx, cy + 1],
        ];
        for (const [nx, ny] of nbrs) {
          if (nx < 0 || nx >= gridX || ny < 0 || ny >= gridY) continue;
          const nIdx = ny * gridX + nx;
          if (!visited[nIdx] && cellLum[nIdx] >= brightThresh) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }

      satAvg /= Math.max(1, size);
      // Skip tiny speckles (< 2 cells) or huge daylight walls (> 45% of frame)
      if (size < 2 || size > gridX * gridY * 0.45) continue;

      const x = Math.max(0, (minX - 0.15) / gridX);
      const y = Math.max(0, (minY - 0.15) / gridY);
      const rw = Math.min(1 - x, (maxX - minX + 1.3) / gridX);
      const rh = Math.min(1 - y, (maxY - minY + 1.3) / gridY);
      const isGlare = size <= 4 && satAvg > 0.35;

      results.push({
        id: `auto-${isGlare ? "glare" : "scr"}-${tSec.toFixed(1)}-${gx}-${gy}`,
        label: isGlare ? "Screen / Glare Spot" : "Bright Screen / Display",
        source: isGlare ? "AUTO_GLARE" : "AUTO_SCREEN",
        x,
        y,
        w: rw,
        h: rh,
        startSec: Number(Math.max(0, tSec - windowStepSec * 0.5).toFixed(1)),
        endSec: Number((tSec + windowStepSec * 0.6).toFixed(1)),
        enabled: true,
        reason: isGlare
          ? "High-luminance specular glare detected (possible glass/screen reflection)."
          : "Bright backlit surface detected (possible laptop/phone screen, window, or ID card).",
      });
    }
  }

  return results.slice(0, 3);
}

/** Merge temporally adjacent regions of the same source with strong overlap. */
function mergeOverlappingRegions(regions: BlurRegion[]): BlurRegion[] {
  const sorted = [...regions].sort((a, b) => a.startSec - b.startSec);
  const out: BlurRegion[] = [];

  for (const r of sorted) {
    const match = out.find((e) => {
      if (e.source !== r.source) return false;
      if (r.startSec > e.endSec + 1.2) return false;
      const ix0 = Math.max(e.x, r.x);
      const iy0 = Math.max(e.y, r.y);
      const ix1 = Math.min(e.x + e.w, r.x + r.w);
      const iy1 = Math.min(e.y + e.h, r.y + r.h);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      const minArea = Math.min(e.w * e.h, r.w * r.h);
      return minArea > 0 && inter / minArea >= 0.35;
    });

    if (match) {
      const nx0 = Math.min(match.x, r.x);
      const ny0 = Math.min(match.y, r.y);
      const nx1 = Math.max(match.x + match.w, r.x + r.w);
      const ny1 = Math.max(match.y + match.h, r.y + r.h);
      match.x = nx0;
      match.y = ny0;
      match.w = nx1 - nx0;
      match.h = ny1 - ny0;
      match.endSec = Math.max(match.endSec, r.endSec);
    } else {
      out.push({ ...r });
    }
  }

  return out;
}

/**
 * Sample keyframes from a local `<video>` element and run zero-upload
 * screen/glare, BarcodeDetector QR, and optional Tesseract WASM sensitive-text checks.
 */
export async function scanVideoKeyframesLocally(
  videoUrl: string,
  durationSec: number,
  options?: { runOcr?: boolean; onProgress?: (msg: string) => void }
): Promise<{ blurRegions: BlurRegion[]; scannedKeyframes: number; barcodeSupported: boolean; ocrChecked: boolean }> {
  const runOcr = options?.runOcr ?? true;
  const onProgress = options?.onProgress;

  const vid = document.createElement("video");
  vid.src = videoUrl;
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = "auto";

  await new Promise<void>((resolve, reject) => {
    vid.onloadedmetadata = () => resolve();
    vid.onerror = () => reject(new Error("Could not load video for local frame scan."));
  });

  const dur = Math.max(0.5, durationSec || vid.duration || 1);
  const stepSec = Math.max(1.0, dur / 12);
  const times: number[] = [];
  for (let t = 0.25; t < dur - 0.1; t += stepSec) {
    times.push(Number(t.toFixed(2)));
  }
  if (times.length === 0) times.push(0);

  const canvas = document.createElement("canvas");
  canvas.width = Math.min(480, vid.videoWidth || 480);
  canvas.height = Math.max(1, Math.round((canvas.width / Math.max(1, vid.videoWidth || 16)) * (vid.videoHeight || 9)));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { blurRegions: [], scannedKeyframes: 0, barcodeSupported: false, ocrChecked: false };
  }

  const BarcodeDetectorCtor = (window as unknown as {
    BarcodeDetector?: new () => { detect: (src: HTMLCanvasElement) => Promise<Array<{ boundingBox?: DOMRectReadOnly; rawValue?: string }>> };
  }).BarcodeDetector;
  const detector = BarcodeDetectorCtor ? new BarcodeDetectorCtor() : null;

  const rawRegions: BlurRegion[] = [];
  let ocrChecked = false;

  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    onProgress?.(`Scanning frame ${i + 1} / ${times.length} (${t.toFixed(1)}s)…`);
    await new Promise<void>((resolve) => {
      vid.onseeked = () => resolve();
      vid.currentTime = t;
    });

    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);

    // 1. Bright screens & glare clusters
    rawRegions.push(...detectScreensAndGlare(img, t, stepSec));

    // 2. Native QR / Barcode detection (zero network calls)
    if (detector) {
      try {
        const codes = await detector.detect(canvas);
        for (const c of codes) {
          if (!c.boundingBox) continue;
          const b = c.boundingBox;
          rawRegions.push({
            id: `auto-qr-${t.toFixed(1)}-${Math.round(b.x)}`,
            label: "QR / Barcode",
            source: "AUTO_QR",
            x: Math.max(0, b.x / canvas.width),
            y: Math.max(0, b.y / canvas.height),
            w: Math.min(1, b.width / canvas.width),
            h: Math.min(1, b.height / canvas.height),
            startSec: Number(Math.max(0, t - stepSec * 0.5).toFixed(1)),
            endSec: Number((t + stepSec * 0.6).toFixed(1)),
            enabled: true,
            reason: "QR code or barcode detected (could expose UPI VPA, ticket, or courier tracking ID).",
          });
        }
      } catch {
        // BarcodeDetector failed on this platform/frame; continue safely
      }
    }

    // 3. Optional local Tesseract WASM OCR on up to 3 representative frames
    if (runOcr && (i === 0 || i === Math.floor(times.length / 2) || i === times.length - 1)) {
      try {
        const dataUrl = canvas.toDataURL("image/png");
        const ocr = await runLocalOcrOnImage(dataUrl);
        ocrChecked = true;
        if (ocr) {
          for (const box of ocr.highlights) {
            if (box.confidence < 45) continue;
            rawRegions.push({
              id: `auto-ocr-${t.toFixed(1)}-${Math.round(box.x0)}`,
              label: "Sensitive Text / Digits",
              source: "AUTO_OCR",
              x: Math.max(0, box.x0 / canvas.width),
              y: Math.max(0, box.y0 / canvas.height),
              w: Math.min(1, (box.x1 - box.x0) / canvas.width),
              h: Math.min(1, (box.y1 - box.y0) / canvas.height),
              startSec: Number(Math.max(0, t - stepSec * 0.6).toFixed(1)),
              endSec: Number((t + stepSec * 0.8).toFixed(1)),
              enabled: true,
              reason: `Local OCR matched financial/ID text (${box.confidence.toFixed(0)}% conf).`,
            });
          }
        }
      } catch {
        // Skip OCR gracefully if unavailable
      }
    }
  }

  return {
    blurRegions: mergeOverlappingRegions(rawRegions),
    scannedKeyframes: times.length,
    barcodeSupported: Boolean(detector),
    ocrChecked,
  };
}

/**
 * Re-encode a sanitized safe copy of the video completely inside the browser:
 *  - Pixelates active blur boxes `(x, y, w, h, t0, t1)`
 *  - Applies cascaded 50/100/150 Hz (or 60/120/180 Hz) notch filters to erase power-grid hum
 *  - Mutes user-selected `[startSec - endSec]` speech/keystroke windows
 *  - Strips 100% of container metadata (GPS ©xyz, camera/encoder tags) automatically
 */
export async function exportSafeRedactedVideo(params: {
  videoUrl: string;
  blurRegions: BlurRegion[];
  audioWindows: AudioRiskWindow[];
  gridFamilyHz: 50 | 60 | null;
  notchEnfAudio: boolean;
  onProgress?: (pct: number) => void;
}): Promise<Blob> {
  const { videoUrl, blurRegions, audioWindows, gridFamilyHz, notchEnfAudio, onProgress } = params;
  const activeBoxes = blurRegions.filter((b) => b.enabled);
  const muteWindows = audioWindows.filter((w) => w.muteEnabled);

  const vid = document.createElement("video");
  vid.src = videoUrl;
  vid.playsInline = true;
  vid.muted = false;
  vid.crossOrigin = "anonymous";

  await new Promise<void>((resolve, reject) => {
    vid.onloadedmetadata = () => resolve();
    vid.onerror = () => reject(new Error("Could not load video for local redaction export."));
  });

  const width = vid.videoWidth || 640;
  const height = vid.videoHeight || 360;
  const dur = Math.max(0.5, vid.duration || 1);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const tmpCanvas = document.createElement("canvas");
  const tmpCtx = tmpCanvas.getContext("2d");

  const canvasStream = canvas.captureStream(30);

  // Audio processing chain: source -> cascaded ENF notch filters -> dynamic mute gain -> MediaStreamDestination
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaElementSource(vid);
  const dest = audioCtx.createMediaStreamDestination();
  let tail: AudioNode = source;

  if (notchEnfAudio) {
    const baseHz = gridFamilyHz === 60 ? 60 : 50;
    for (const mult of [1, 2, 3]) {
      const notch = audioCtx.createBiquadFilter();
      notch.type = "notch";
      notch.frequency.value = baseHz * mult;
      notch.Q.value = 18;
      tail.connect(notch);
      tail = notch;
    }
  }

  const muteGain = audioCtx.createGain();
  muteGain.gain.value = 1;
  tail.connect(muteGain);
  muteGain.connect(dest);

  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
    ? "video/webm;codecs=vp9,opus"
    : MediaRecorder.isTypeSupported("video/webm")
      ? "video/webm"
      : "";
  const recorder = mime
    ? new MediaRecorder(combinedStream, { mimeType: mime, videoBitsPerSecond: 2_500_000 })
    : new MediaRecorder(combinedStream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    recorder.onerror = () => reject(new Error("Local video recording failed."));
  });

  recorder.start(250);
  await audioCtx.resume().catch(() => {});
  vid.currentTime = 0;
  await vid.play();

  const drawLoop = () => {
    if (vid.paused || vid.ended) return;
    const t = vid.currentTime;
    onProgress?.(Math.min(99, Math.round((t / dur) * 100)));

    ctx.drawImage(vid, 0, 0, width, height);

    // Apply heavy pixelation over active blur regions for timestamp t
    for (const box of activeBoxes) {
      if (t < box.startSec || t > box.endSec) continue;
      const bx = Math.floor(box.x * width);
      const by = Math.floor(box.y * height);
      const bw = Math.max(8, Math.floor(box.w * width));
      const bh = Math.max(8, Math.floor(box.h * height));

      if (tmpCtx) {
        const pxW = Math.max(2, Math.floor(bw / 16));
        const pxH = Math.max(2, Math.floor(bh / 16));
        tmpCanvas.width = pxW;
        tmpCanvas.height = pxH;
        tmpCtx.imageSmoothingEnabled = false;
        tmpCtx.drawImage(canvas, bx, by, bw, bh, 0, 0, pxW, pxH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmpCanvas, 0, 0, pxW, pxH, bx, by, bw, bh);
        ctx.imageSmoothingEnabled = true;
      } else {
        ctx.fillStyle = "#0F172A";
        ctx.fillRect(bx, by, bw, bh);
      }
    }

    // Mute gain inside any muted audio privacy window
    const shouldMute = muteWindows.some((w) => t >= w.startSec && t <= w.endSec);
    muteGain.gain.setTargetAtTime(shouldMute ? 0 : 1, audioCtx.currentTime, 0.015);

    requestAnimationFrame(drawLoop);
  };

  await new Promise<void>((resolve) => {
    vid.onended = () => resolve();
    drawLoop();
  });

  onProgress?.(100);
  recorder.stop();
  const blob = await donePromise;
  await audioCtx.close().catch(() => {});
  return blob;
}
