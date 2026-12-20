/**
 * Pure-Canvas Pixel Forensics (0 external dependencies, 100% browser-local).
 *
 * 1. Edge-Normalized Error Level Analysis (ELA):
 *    Re-encodes the image as JPEG Q=0.90 and computes 8x8 block residual
 *    divided by local gradient magnitude so sharp black text on white paper
 *    does not trigger false alarms. Detects uniform WhatsApp re-compression.
 * 2. Copy-Move Clone Detection (O(N log N) quantized block sort):
 *    Flags clusters of >= 4 non-flat, 2D-structured 16x16 blocks sharing the
 *    same displacement vector (dx, dy).
 *
 * Forensic boundary: Pixel anomalies are UNCERTAIN indicators for human review,
 * never standalone proof of tampering.
 */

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
  maxBlockZ: number;
  elaSuspicious: boolean;
  uniformRecompression: boolean;
  cloneRegions: CloneRegion[];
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

export async function analyzeImagePixels(imageUrl: string): Promise<PixelForensicReport | null> {
  if (typeof document === "undefined") return null;
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = imageUrl;
  });

  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(32, Math.floor((img.naturalWidth || 64) * scale));
  const h = Math.max(32, Math.floor((img.naturalHeight || 64) * scale));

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
      // Skip flat white background and pure 1D straight table borders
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

  const summary = uniformRecompression
    ? `Uniform re-compression detected (e.g. WhatsApp/messenger) — ELA flattened (max z=${maxBlockZ.toFixed(1)}). Rely on OCR UTR & invoice math checks.`
    : elaSuspicious || cloneRegions.length > 0
      ? `Pixel anomaly indicator: ELA max z=${maxBlockZ.toFixed(1)}, candidate clone clusters=${cloneRegions.length}. Inspect heatmap & corroborate.`
      : `No strong pixel outlier (ELA max z=${maxBlockZ.toFixed(1)}, clones=${cloneRegions.length}). Absence of anomaly is not proof of authenticity.`;

  return {
    width: w,
    height: h,
    elaHeatmapDataUrl: cHeat.toDataURL("image/png"),
    maxBlockZ: Number(maxBlockZ.toFixed(2)),
    elaSuspicious,
    uniformRecompression,
    cloneRegions: cloneRegions.slice(0, 5),
    summary,
  };
}
