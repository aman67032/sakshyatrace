/**
 * Pure-Canvas Pixel & 8x8 DCT Double-Quantization Forensics (0 external dependencies, 100% browser-local).
 *
 * 1. Edge-Normalized Error Level Analysis (ELA):
 *    Re-encodes the image as JPEG Q=0.90 and computes 8x8 block residual
 *    divided by local gradient magnitude so sharp black text on white paper
 *    does not trigger false alarms. Detects uniform WhatsApp re-compression.
 * 2. 1:1 Unscaled 8x8 DCT Double-Quantization (DJPEG) Analysis:
 *    Parses raw JPEG DQT (Q2), recovers pre-WhatsApp primary compression quality Q1
 *    from periodic DCT comb histograms, and localizes single-compressed spliced patches
 *    inside a double-compressed background even when EXIF = 0 and spatial ELA is flattened.
 * 3. Copy-Move Clone Detection (O(N log N) quantized block sort):
 *    Flags clusters of >= 4 non-flat, 2D-structured 16x16 blocks sharing the
 *    same displacement vector (dx, dy).
 *
 * Forensic boundary: Pixel/DCT anomalies are UNCERTAIN indicators for human review,
 * never standalone proof of tampering.
 */

import {
  analyzeDjpegBlocks,
  inspectJpegBitstream,
  type DjpegLaunderedPatch,
  type JpegBitstreamReport,
} from "@/lib/jpegForensics";

export interface CloneRegion {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  size: number;
  count: number;
}

export interface PixelForensicReport {
  width: number;
  height: number;
  elaHeatmapDataUrl: string;
  djpegHeatmapDataUrl: string | null;
  maxBlockZ: number;
  elaSuspicious: boolean;
  uniformRecompression: boolean;
  cloneRegions: CloneRegion[];
  jpegHeader: JpegBitstreamReport | null;
  djpegDetected: boolean;
  estimatedPreWaQ1: number | null;
  djpegLaunderedPatch: DjpegLaunderedPatch | null;
  summary: string;
}

function toLuma(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const k = i * 4;
    out[i] = 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
  }
  return out;
}

export async function analyzeImagePixels(
  imageUrl: string,
  rawBytes?: Uint8Array
): Promise<PixelForensicReport | null> {
  if (typeof document === "undefined") return null;

  let jpegBytes = rawBytes;
  if (!jpegBytes && (imageUrl.startsWith("blob:") || imageUrl.startsWith("/"))) {
    try {
      const resp = await fetch(imageUrl);
      if (resp.ok) {
        jpegBytes = new Uint8Array(await resp.arrayBuffer());
      }
    } catch {
      // Proceed with canvas-only ELA if raw bytes cannot be fetched
    }
  }

  const jpegHeader = jpegBytes ? inspectJpegBitstream(jpegBytes) : null;

  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = imageUrl;
  });

  // 1:1 unscaled 8x8 DCT Double-Quantization check (must NOT rescale, or 8x8 JPEG block grid breaks!)
  let djpegDetected = false;
  let estimatedPreWaQ1: number | null = null;
  let djpegLaunderedPatch: DjpegLaunderedPatch | null = null;
  let djpegHeatmapDataUrl: string | null = null;

  const natW = img.naturalWidth || 0;
  const natH = img.naturalHeight || 0;
  if (
    jpegHeader?.isJpeg &&
    jpegHeader.lumaDqt64Spatial &&
    jpegHeader.estimatedQ2 !== null &&
    natW >= 96 &&
    natH >= 96
  ) {
    const cropW = Math.min(natW, 2048);
    const cropH = Math.min(natH, 2048);
    const cNative = document.createElement("canvas");
    cNative.width = cropW;
    cNative.height = cropH;
    const ctxNative = cNative.getContext("2d", { willReadFrequently: true });
    if (ctxNative) {
      // Draw 1:1 unscaled top-left crop so 8x8 macroblock boundaries align exactly
      ctxNative.drawImage(img, 0, 0, cropW, cropH, 0, 0, cropW, cropH);
      const nativeRgba = ctxNative.getImageData(0, 0, cropW, cropH).data;
      const djpeg = analyzeDjpegBlocks(
        nativeRgba,
        cropW,
        cropH,
        jpegHeader.lumaDqt64Spatial,
        jpegHeader.estimatedQ2
      );
      djpegDetected = djpeg.djpegDetected;
      estimatedPreWaQ1 = djpeg.estimatedPreWaQ1;
      djpegLaunderedPatch = djpeg.launderedPatch;

      if (djpeg.blockHeatmap) {
        const { bh, bw, scores } = djpeg.blockHeatmap;
        const cDq = document.createElement("canvas");
        cDq.width = bw * 8;
        cDq.height = bh * 8;
        const ctxDq = cDq.getContext("2d");
        if (ctxDq) {
          ctxDq.drawImage(cNative, 0, 0, bw * 8, bh * 8, 0, 0, bw * 8, bh * 8);
          for (let by = 0; by < bh; by++) {
            for (let bx = 0; bx < bw; bx++) {
              const s = scores[by * bw + bx];
              if (s > 0.6) {
                const alpha = Math.min(0.72, 0.16 + s * 0.045);
                ctxDq.fillStyle = `rgba(220, 38, 38, ${alpha.toFixed(3)})`;
                ctxDq.fillRect(bx * 8, by * 8, 8, 8);
              } else if (s < -0.6) {
                const alpha = Math.min(0.35, 0.08 + Math.abs(s) * 0.02);
                ctxDq.fillStyle = `rgba(13, 148, 136, ${alpha.toFixed(3)})`;
                ctxDq.fillRect(bx * 8, by * 8, 8, 8);
              }
            }
          }
          if (djpegLaunderedPatch) {
            ctxDq.strokeStyle = "#f59e0b";
            ctxDq.lineWidth = 3;
            ctxDq.strokeRect(
              djpegLaunderedPatch.xPx,
              djpegLaunderedPatch.yPx,
              djpegLaunderedPatch.wPx,
              djpegLaunderedPatch.hPx
            );
          }
          djpegHeatmapDataUrl = cDq.toDataURL("image/png");
        }
      }
    }
  }

  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(natW || 1, natH || 1));
  const w = Math.max(32, Math.floor((natW || 64) * scale));
  const h = Math.max(32, Math.floor((natH || 64) * scale));

  const cOrig = document.createElement("canvas");
  cOrig.width = w;
  cOrig.height = h;
  const ctxOrig = cOrig.getContext("2d", { willReadFrequently: true });
  if (!ctxOrig) return null;
  ctxOrig.drawImage(img, 0, 0, w, h);
  const origData = ctxOrig.getImageData(0, 0, w, h).data;

  // Re-encode at JPEG Q=0.90 for ELA
  const reencUrl = cOrig.toDataURL("image/jpeg", 0.9);
  const reencImg = new Image();
  await new Promise<void>((resolve, reject) => {
    reencImg.onload = () => resolve();
    reencImg.onerror = () => reject(new Error("Could not re-encode image"));
    reencImg.src = reencUrl;
  });

  const cRe = document.createElement("canvas");
  cRe.width = w;
  cRe.height = h;
  const ctxRe = cRe.getContext("2d", { willReadFrequently: true });
  if (!ctxRe) return null;
  ctxRe.drawImage(reencImg, 0, 0, w, h);
  const reData = ctxRe.getImageData(0, 0, w, h).data;

  // Build ELA heatmap canvas
  const cHeat = document.createElement("canvas");
  cHeat.width = w;
  cHeat.height = h;
  const ctxHeat = cHeat.getContext("2d");
  if (!ctxHeat) return null;
  const heatImg = ctxHeat.createImageData(w, h);
  const origLuma = toLuma(origData, w, h);

  const bxCount = Math.floor(w / 8);
  const byCount = Math.floor(h / 8);
  const normResiduals: number[] = [];
  const rawResiduals: number[] = [];

  for (let by = 0; by < byCount; by++) {
    for (let bx = 0; bx < bxCount; bx++) {
      let resSum = 0;
      let edgeSum = 0;
      for (let dy = 0; dy < 8; dy++) {
        for (let dx = 0; dx < 8; dx++) {
          const x = bx * 8 + dx;
          const y = by * 8 + dy;
          const idx = (y * w + x) * 4;
          const diff =
            (Math.abs(origData[idx] - reData[idx]) +
              Math.abs(origData[idx + 1] - reData[idx + 1]) +
              Math.abs(origData[idx + 2] - reData[idx + 2])) /
            3;
          resSum += diff;

          const v = Math.min(255, Math.round(diff * 14));
          heatImg.data[idx] = v;
          heatImg.data[idx + 1] = Math.round(v * 0.35);
          heatImg.data[idx + 2] = Math.max(0, 120 - v);
          heatImg.data[idx + 3] = 255;

          if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
            const gx = Math.abs(origLuma[y * w + (x + 1)] - origLuma[y * w + (x - 1)]);
            const gy = Math.abs(origLuma[(y + 1) * w + x] - origLuma[(y - 1) * w + x]);
            edgeSum += gx + gy;
          }
        }
      }
      const meanRes = resSum / 64;
      const meanEdge = edgeSum / 64;
      rawResiduals.push(meanRes);
      normResiduals.push(meanRes / (meanEdge * 0.15 + 3.0));
    }
  }
  ctxHeat.putImageData(heatImg, 0, 0);

  const meanRaw = rawResiduals.reduce((a, b) => a + b, 0) / Math.max(1, rawResiduals.length);
  const stdRaw = Math.sqrt(
    rawResiduals.reduce((a, b) => a + (b - meanRaw) ** 2, 0) / Math.max(1, rawResiduals.length)
  );
  const uniformRecompression = stdRaw < 1.2 && meanRaw < 3.5;

  const meanN = normResiduals.reduce((a, b) => a + b, 0) / Math.max(1, normResiduals.length);
  const stdN =
    Math.sqrt(
      normResiduals.reduce((a, b) => a + (b - meanN) ** 2, 0) / Math.max(1, normResiduals.length)
    ) + 1e-6;
  let maxBlockZ = 0;
  for (const r of normResiduals) {
    const z = (r - meanN) / stdN;
    if (z > maxBlockZ) maxBlockZ = z;
  }
  const elaSuspicious = !uniformRecompression && maxBlockZ >= 6.5;

  // Lightweight Copy-Move detection using quantized 16x16 luma signatures on 2D-textured blocks
  const blockSize = 16;
  const stride = 8;
  const features: Array<{ x: number; y: number; key: string }> = [];
  for (let y = 0; y <= h - blockSize; y += stride) {
    for (let x = 0; x <= w - blockSize; x += stride) {
      let sum = 0;
      let sum2 = 0;
      let gx2 = 0;
      let gy2 = 0;
      const sub = new Array<number>(16).fill(0);
      for (let dy = 0; dy < blockSize; dy++) {
        for (let dx = 0; dx < blockSize; dx++) {
          const val = origLuma[(y + dy) * w + (x + dx)];
          sum += val;
          sum2 += val * val;
          const sIdx = Math.floor(dy / 4) * 4 + Math.floor(dx / 4);
          sub[sIdx] += val;
          if (dx > 0 && dy > 0) {
            const gx = val - origLuma[(y + dy) * w + (x + dx - 1)];
            const gy = val - origLuma[(y + dy - 1) * w + (x + dx)];
            gx2 += gx * gx;
            gy2 += gy * gy;
          }
        }
      }
      const mean = sum / (blockSize * blockSize);
      const variance = sum2 / (blockSize * blockSize) - mean * mean;
      if (variance < 180 || gx2 < 4000 || gy2 < 4000) continue;
      const key = sub.map((v) => Math.round(v / 16 / 16)).join(",");
      features.push({ x, y, key });
    }
  }

  features.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const shiftCounts = new Map<string, Array<{ x1: number; y1: number; x2: number; y2: number }>>();
  for (let i = 0; i < features.length - 1; i++) {
    let j = i + 1;
    while (j < features.length && features[j].key === features[i].key && j - i < 8) {
      const a = features[i];
      const b = features[j];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (dist >= 24) {
        const dx = b.x >= a.x ? b.x - a.x : a.x - b.x;
        const dy = b.x >= a.x ? b.y - a.y : a.y - b.y;
        const sk = `${dx},${dy}`;
        const list = shiftCounts.get(sk) ?? [];
        list.push(
          b.x >= a.x
            ? { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
            : { x1: b.x, y1: b.y, x2: a.x, y2: a.y }
        );
        shiftCounts.set(sk, list);
      }
      j++;
    }
  }

  const cloneRegions: CloneRegion[] = [];
  for (const pairs of shiftCounts.values()) {
    if (pairs.length >= 4) {
      const sample = pairs[0];
      cloneRegions.push({
        x1: sample.x1,
        y1: sample.y1,
        x2: sample.x2,
        y2: sample.y2,
        size: blockSize,
        count: pairs.length,
      });
    }
  }

  const q2Label = jpegHeader?.estimatedQ2 ? `Q2≈${jpegHeader.estimatedQ2}` : "re-encode";
  const summary = djpegLaunderedPatch
    ? `8×8 DCT Double-Quantization anomaly: background carries pre-recompression Q1≈${estimatedPreWaQ1} → ${q2Label}, while patch (${djpegLaunderedPatch.xPx},${djpegLaunderedPatch.yPx}, ${djpegLaunderedPatch.wPx}×${djpegLaunderedPatch.hPx}) lacks Q1 combs (d=${djpegLaunderedPatch.effectSizeD}).`
    : djpegDetected && estimatedPreWaQ1
      ? `Recovered pre-WhatsApp Double-JPEG history (Q1≈${estimatedPreWaQ1} → ${q2Label}) across 8×8 DCT blocks with 0 localized splice outliers.`
      : uniformRecompression
        ? `Uniform re-compression (${q2Label}, ${jpegHeader?.chromaSubsampling ?? "JFIF"}) — spatial ELA flattened (max z=${maxBlockZ.toFixed(1)}). Rely on OCR UTR & invoice math checks.`
        : elaSuspicious || cloneRegions.length > 0
          ? `Pixel anomaly indicator: ELA max z=${maxBlockZ.toFixed(1)}, candidate clone clusters=${cloneRegions.length}. Inspect heatmap & corroborate.`
          : `No strong pixel/DCT outlier (ELA max z=${maxBlockZ.toFixed(1)}, clones=${cloneRegions.length}). Absence of anomaly is not proof of authenticity.`;

  return {
    width: w,
    height: h,
    elaHeatmapDataUrl: cHeat.toDataURL("image/png"),
    djpegHeatmapDataUrl,
    maxBlockZ: Number(maxBlockZ.toFixed(2)),
    elaSuspicious,
    uniformRecompression,
    cloneRegions: cloneRegions.slice(0, 5),
    jpegHeader,
    djpegDetected,
    estimatedPreWaQ1,
    djpegLaunderedPatch,
    summary,
  };
}
