/**
 * Pure-TypeScript JPEG JFIF bitstream & 8x8 DCT Double-Quantization (DJPEG) forensics.
 * 100% browser-local, 0 external dependencies, 0 network calls.
 *
 * 1. Parses APP0 (JFIF), APP1 (EXIF / XMP), APP2 (ICC), APP13 (8BIM/Photoshop), COM,
 *    DQT (64-entry zigzag luminance quantization matrix -> IJG quality Q2),
 *    SOF0/SOF2 (Baseline vs Progressive + 4:2:0 / 4:2:2 / 4:4:4 chroma subsampling),
 *    and trailing bytes past EOI (0xFFD9).
 * 2. Detects spoofed WhatsApp (-WA) filenames whose JFIF/DQT/subsampling contradicts
 *    WhatsApp's media transcoder.
 * 3. Estimates pre-WhatsApp primary JPEG quality Q1 via Bianchi-Piva Gaussian-convolved
 *    DCT Double-Quantization comb likelihoods and localizes pre-WhatsApp edited patches
 *    (single-quantized blocks inside a double-quantized background) even when EXIF = 0.
 */

export interface JpegBitstreamReport {
  isJpeg: boolean;
  markers: string[];
  sofType: "SOF0_BASELINE" | "SOF2_PROGRESSIVE" | "UNKNOWN";
  width: number;
  height: number;
  chromaSubsampling: string;
  estimatedQ2: number | null;
  lumaDqt64Spatial: Float64Array | null;
  hasJfif: boolean;
  hasExifApp1: boolean;
  hasXmp: boolean;
  hasIcc: boolean;
  editorSignatures: string[];
  trailingBytesAfterEoi: number;
  claimsWaFilename: boolean;
  waProfileCompatible: boolean;
  containerNotes: string[];
  spoofReasons: string[];
}

export interface DjpegLaunderedPatch {
  xPx: number;
  yPx: number;
  wPx: number;
  hPx: number;
  patchSqLogOdds: number;
  bgDqMedianLogOdds: number;
  effectSizeD: number;
}

export interface DjpegForensicResult {
  djpegDetected: boolean;
  dqLogLikelihoodGain: number;
  estimatedPreWaQ1: number | null;
  launderedPatch: DjpegLaunderedPatch | null;
  blockHeatmap?: {
    bh: number;
    bw: number;
    scores: Float32Array;
  };
}

const ZIGZAG: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0, 1], [1, 0], [2, 0], [1, 1], [0, 2], [0, 3], [1, 2],
  [2, 1], [3, 0], [4, 0], [3, 1], [2, 2], [1, 3], [0, 4], [0, 5],
  [1, 4], [2, 3], [3, 2], [4, 1], [5, 0], [6, 0], [5, 1], [4, 2],
  [3, 3], [2, 4], [1, 5], [0, 6], [0, 7], [1, 6], [2, 5], [3, 4],
  [4, 3], [5, 2], [6, 1], [7, 0], [7, 1], [6, 2], [5, 3], [4, 4],
  [3, 5], [2, 6], [1, 7], [2, 7], [3, 6], [4, 5], [5, 4], [6, 3],
  [7, 2], [7, 3], [6, 4], [5, 5], [4, 6], [3, 7], [4, 7], [5, 6],
  [6, 5], [7, 4], [7, 5], [6, 6], [5, 7], [6, 7], [7, 6], [7, 7],
];

const STD_IJG_LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

const EDITOR_RE = /(photoshop|canva|gimp|illustrator|lightroom|picsart|snapseed|8bim|figma|affinity)/gi;

export function ijgLumaDqtSpatial(quality: number): Float64Array {
  const scale = quality < 50 ? 5000 / quality : 200 - 2 * quality;
  const out = new Float64Array(64);
  for (let i = 0; i < 64; i++) {
    const q = Math.floor((STD_IJG_LUMA[i] * scale + 50) / 100);
    out[i] = Math.max(1, Math.min(255, q));
  }
  return out;
}

function estimateIjgQuality(q2Spatial: Float64Array): number {
  let bestQ = 75;
  let bestErr = Infinity;
  for (let q = 10; q <= 100; q++) {
    const cand = ijgLumaDqtSpatial(q);
    let err = 0;
    for (let i = 0; i < 64; i++) err += Math.abs(cand[i] - q2Spatial[i]);
    if (err < bestErr) {
      bestErr = err;
      bestQ = q;
    }
  }
  return bestQ;
}

function sliceToLatin1(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.length, start + len);
  let out = "";
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function findEoiOffset(bytes: Uint8Array, fromIdx: number): number {
  for (let i = fromIdx; i < bytes.length - 1; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return i + 2;
  }
  return bytes.length;
}

export function inspectJpegBitstream(bytes: Uint8Array, fileName = ""): JpegBitstreamReport {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return {
      isJpeg: false,
      markers: [],
      sofType: "UNKNOWN",
      width: 0,
      height: 0,
      chromaSubsampling: "UNKNOWN",
      estimatedQ2: null,
      lumaDqt64Spatial: null,
      hasJfif: false,
      hasExifApp1: false,
      hasXmp: false,
      hasIcc: false,
      editorSignatures: [],
      trailingBytesAfterEoi: 0,
      claimsWaFilename: false,
      waProfileCompatible: false,
      containerNotes: [],
      spoofReasons: [],
    };
  }

  let i = 2;
  const markers: string[] = [];
  let firstDqtZz: number[] | null = null;
  let sofType: "SOF0_BASELINE" | "SOF2_PROGRESSIVE" | "UNKNOWN" = "UNKNOWN";
  let width = 0;
  let height = 0;
  const sampling: string[] = [];
  let hasJfif = false;
  let hasExifApp1 = false;
  let hasXmp = false;
  let hasIcc = false;
  const editorSignatures: string[] = [];
  let eoiOffset = bytes.length;

  while (i < bytes.length - 1) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) break;
    const m = bytes[i];
    i++;

    if (m === 0xd9) {
      markers.push("EOI");
      eoiOffset = i;
      break;
    }
    if (m === 0xda) {
      markers.push("SOS");
      eoiOffset = findEoiOffset(bytes, i);
      break;
    }
    if ((m >= 0xd0 && m <= 0xd8) || m === 0x01) continue;
    if (i + 2 > bytes.length) break;

    const segLen = (bytes[i] << 8) | bytes[i + 1];
    if (segLen < 2 || i + segLen > bytes.length) break;
    const pStart = i + 2;
    const pLen = segLen - 2;
    i += segLen;

    if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) {
      const name = m === 0xfe ? "COM" : `APP${m - 0xe0}`;
      markers.push(name);
      const text = sliceToLatin1(bytes, pStart, Math.min(pLen, 8192));
      if (m === 0xe0 && text.startsWith("JFIF")) hasJfif = true;
      if (m === 0xe1 && text.startsWith("Exif\0\0")) hasExifApp1 = true;
      if (m === 0xe1 && text.includes("ns.adobe.com/xap")) hasXmp = true;
      if (m === 0xe2 && text.startsWith("ICC_PROFILE")) hasIcc = true;
      EDITOR_RE.lastIndex = 0;
      let hit: RegExpExecArray | null;
      while ((hit = EDITOR_RE.exec(text)) !== null) {
        const label = hit[1].toLowerCase();
        if (!editorSignatures.includes(label)) editorSignatures.push(label);
      }
    } else if (m === 0xdb) {
      markers.push("DQT");
      let p = pStart;
      const pEnd = pStart + pLen;
      while (p < pEnd) {
        const prec = bytes[p] >> 4;
        p++;
        if (prec === 0 && p + 64 <= pEnd) {
          if (!firstDqtZz) {
            firstDqtZz = Array.from(bytes.subarray(p, p + 64));
          }
          p += 64;
        } else if (prec !== 0 && p + 128 <= pEnd) {
          if (!firstDqtZz) {
            const arr: number[] = [];
            for (let k = 0; k < 64; k++) {
              arr.push((bytes[p + 2 * k] << 8) | bytes[p + 2 * k + 1]);
            }
            firstDqtZz = arr;
          }
          p += 128;
        } else {
          break;
        }
      }
    } else if (m === 0xc0 || m === 0xc2) {
      sofType = m === 0xc0 ? "SOF0_BASELINE" : "SOF2_PROGRESSIVE";
      markers.push(sofType);
      if (pLen >= 6) {
        height = (bytes[pStart + 1] << 8) | bytes[pStart + 2];
        width = (bytes[pStart + 3] << 8) | bytes[pStart + 4];
        const ncomp = bytes[pStart + 5];
        for (let c = 0; c < ncomp; c++) {
          if (6 + 3 * c + 2 < pLen) {
            const samp = bytes[pStart + 6 + 3 * c + 1];
            sampling.push(`${samp >> 4}x${samp & 0x0f}`);
          }
        }
      }
    }
  }

  const sKey = sampling.join(",");
  const chromaSubsampling =
    sKey === "2x2,1x1,1x1"
      ? "4:2:0"
      : sKey === "1x1,1x1,1x1"
        ? "4:4:4"
        : sKey === "2x1,1x1,1x1"
          ? "4:2:2"
          : sampling.length === 1
            ? "GRAYSCALE"
            : sKey || "UNKNOWN";

  let lumaDqt64Spatial: Float64Array | null = null;
  let estimatedQ2: number | null = null;
  if (firstDqtZz && firstDqtZz.length === 64) {
    lumaDqt64Spatial = new Float64Array(64);
    for (let zz = 0; zz < 64; zz++) {
      const [u, v] = ZIGZAG[zz];
      lumaDqt64Spatial[u * 8 + v] = firstDqtZz[zz];
    }
    estimatedQ2 = estimateIjgQuality(lumaDqt64Spatial);
  }

  const trailingBytesAfterEoi = Math.max(0, bytes.length - eoiOffset);
  const claimsWaFilename =
    /(?:^|[-_])wa\d+/i.test(fileName) || fileName.toLowerCase().includes("whatsapp image");

  const spoofReasons: string[] = [];
  const containerNotes: string[] = [];
  if (editorSignatures.length > 0) {
    spoofReasons.push(`Embedded editor/IRB marker (${editorSignatures.join(", ")})`);
  }
  if (claimsWaFilename) {
    if (hasExifApp1 || hasXmp) {
      containerNotes.push(
        "Retains APP1 EXIF/XMP block despite -WA filename (possible 'Send as Document', iOS share, or unstripped copy)"
      );
    }
    if (chromaSubsampling === "4:4:4") {
      spoofReasons.push(
        "Chroma subsampling is 4:4:4 (WhatsApp photo transcoder forces 4:2:0; 4:4:4 indicates direct editor/graphics export)"
      );
    } else if (chromaSubsampling === "4:2:2") {
      containerNotes.push(
        "Chroma subsampling is 4:2:2 (unusual for WhatsApp standard photos; verify if sent as Document)"
      );
    }
    if (estimatedQ2 !== null && estimatedQ2 >= 95) {
      containerNotes.push(
        `Luminance DQT is near-lossless Q≈${estimatedQ2} (verify whether sent as HD / Document or exported from an editor)`
      );
    }
    if (Math.max(width, height) > 4200) {
      containerNotes.push(
        `Dimensions ${width}x${height} exceed WhatsApp HD 4096px ceiling (possible 'Send as Document' original)`
      );
    }
  }
  if (trailingBytesAfterEoi > 16) {
    containerNotes.push(
      `${trailingBytesAfterEoi} trailing bytes after JPEG EOI (0xFFD9) — common in Android Motion Photos/Ultra HDR or appended payloads`
    );
  }

  const waProfileCompatible =
    hasJfif &&
    editorSignatures.length === 0 &&
    (chromaSubsampling === "4:2:0" || chromaSubsampling === "GRAYSCALE") &&
    (estimatedQ2 === null || (estimatedQ2 >= 50 && estimatedQ2 <= 94)) &&
    Math.max(width, height) <= 4200;

  return {
    isJpeg: true,
    markers,
    sofType,
    width,
    height,
    chromaSubsampling,
    estimatedQ2,
    lumaDqt64Spatial,
    hasJfif,
    hasExifApp1,
    hasXmp,
    hasIcc,
    editorSignatures,
    trailingBytesAfterEoi,
    claimsWaFilename,
    waProfileCompatible,
    containerNotes,
    spoofReasons,
  };
}

// Precompute 8x8 orthonormal DCT-II matrix C[k * 8 + x]
const DCT_C = (() => {
  const c = new Float64Array(64);
  for (let k = 0; k < 8; k++) {
    const alpha = k === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8);
    for (let x = 0; x < 8; x++) {
      c[k * 8 + x] = alpha * Math.cos((Math.PI * (2 * x + 1) * k) / 16);
    }
  }
  return c;
})();

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(z: number): number {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

function buildDqLut(hist: Int32Array, q1: number, q2: number, cMax = 45, sigma = 0.85): Float64Array {
  const nBins = 2 * cMax + 1;
  const win = Math.max(3, Math.round(q1 / q2) | 1);
  const half = win >> 1;
  const smooth = new Float64Array(nBins);
  for (let i = 0; i < nBins; i++) {
    let s = 0;
    for (let d = -half; d <= half; d++) {
      const idx = i + d;
      s += idx >= 0 && idx < nBins ? hist[idx] + 0.5 : 0.5;
    }
    smooth[i] = s / win;
  }

  const kLim = Math.ceil(((cMax + 2) * q2) / q1) + 3;
  const pDq = new Float64Array(nBins);
  let sumDq = 0;
  let sumSq = 0;

  for (let ci = 0; ci < nBins; ci++) {
    const c = ci - cMax;
    let mass = 0;
    for (let k = -kLim; k <= kLim; k++) {
      const kInC2 = Math.max(0, Math.min(nBins - 1, Math.round((k * q1) / q2) + cMax));
      const env = smooth[kInC2];
      const hi = ((c + 0.5) * q2 - k * q1) / sigma;
      const lo = ((c - 0.5) * q2 - k * q1) / sigma;
      mass += env * (normCdf(hi) - normCdf(lo));
    }
    pDq[ci] = (q1 / q2) * mass;
    if (c !== 0) {
      sumDq += pDq[ci];
      sumSq += Math.max(smooth[ci], 1e-6);
    }
  }

  const lut = new Float64Array(nBins);
  for (let ci = 0; ci < nBins; ci++) {
    const pDqN = pDq[ci] / (sumDq + 1e-12);
    const pSqN = Math.max(smooth[ci], 1e-6) / (sumSq + 1e-12);
    const r = pDqN / (pSqN + 1e-12);
    lut[ci] = Math.max(0.01, Math.min(100, r));
  }
  return lut;
}

const AC_MODES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 0], [1, 1], [0, 2], [2, 0],
  [1, 2], [2, 1], [0, 3], [3, 0], [2, 2],
  [1, 3], [3, 1],
];

/**
 * Run 1:1 unscaled 8x8 DCT Double-Quantization analysis given decoded RGBA pixels
 * and the JPEG bitstream's luminance DQT matrix.
 */
export function analyzeDjpegBlocks(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  q2Spatial: Float64Array,
  estimatedQ2: number
): DjpegForensicResult {
  const w = Math.min(imgWidth, 2048);
  const h = Math.min(imgHeight, 2048);
  const bh = Math.floor(h / 8);
  const bw = Math.floor(w / 8);
  if (bh < 12 || bw < 12) {
    return { djpegDetected: false, dqLogLikelihoodGain: 0, estimatedPreWaQ1: null, launderedPatch: null };
  }

  const nBlocks = bh * bw;
  const nModes = AC_MODES.length;
  const c2Modes = new Int32Array(nBlocks * nModes);
  const texturedMask = new Uint8Array(nBlocks);
  const tmp = new Float64Array(64);
  const blk = new Float64Array(64);
  const dct = new Float64Array(64);

  let nTextured = 0;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const bIdx = by * bw + bx;
      for (let dy = 0; dy < 8; dy++) {
        const rowOff = ((by * 8 + dy) * imgWidth + bx * 8) * 4;
        for (let dx = 0; dx < 8; dx++) {
          const p = rowOff + dx * 4;
          // ITU-R BT.601 full-range JPEG Y' luma
          blk[dy * 8 + dx] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2] - 128.0;
        }
      }
      // tmp = C * blk
      for (let u = 0; u < 8; u++) {
        for (let x = 0; x < 8; x++) {
          let s = 0;
          for (let y = 0; y < 8; y++) s += DCT_C[u * 8 + y] * blk[y * 8 + x];
          tmp[u * 8 + x] = s;
        }
      }
      // dct = tmp * C^T (only needed rows/cols or full 8x8)
      for (let u = 0; u < 5; u++) {
        for (let v = 0; v < 5; v++) {
          let s = 0;
          for (let x = 0; x < 8; x++) s += tmp[u * 8 + x] * DCT_C[v * 8 + x];
          dct[u * 8 + v] = Math.round(s / q2Spatial[u * 8 + v]);
        }
      }

      const horizAc =
        Math.abs(dct[1]) + Math.abs(dct[2]) + Math.abs(dct[3]) + Math.abs(dct[1 * 8 + 2]);
      const vertAc =
        Math.abs(dct[1 * 8]) + Math.abs(dct[2 * 8]) + Math.abs(dct[3 * 8]) + Math.abs(dct[2 * 8 + 1]);
      const diagAc = Math.abs(dct[1 * 8 + 1]) + Math.abs(dct[2 * 8 + 2]);

      for (let m = 0; m < nModes; m++) {
        const [u, v] = AC_MODES[m];
        c2Modes[bIdx * nModes + m] = dct[u * 8 + v];
      }

      if (horizAc >= 2 && vertAc >= 2 && diagAc >= 1) {
        texturedMask[bIdx] = 1;
        nTextured++;
      }
    }
  }

  if (nTextured < 250) {
    return { djpegDetected: false, dqLogLikelihoodGain: 0, estimatedPreWaQ1: null, launderedPatch: null };
  }

  // Deduplicate identical 12-mode AC signatures so repeated synthetic UI borders cannot mimic a comb
  const seenSigs = new Set<string>();
  const uniqueBlocks: number[] = [];
  for (let bIdx = 0; bIdx < nBlocks; bIdx++) {
    if (!texturedMask[bIdx]) continue;
    let key = "";
    const base = bIdx * nModes;
    for (let m = 0; m < nModes; m++) key += (m ? "," : "") + c2Modes[base + m];
    if (!seenSigs.has(key)) {
      seenSigs.add(key);
      uniqueBlocks.push(bIdx);
    }
  }

  if (uniqueBlocks.length < 200) {
    return { djpegDetected: false, dqLogLikelihoodGain: 0, estimatedPreWaQ1: null, launderedPatch: null };
  }

  const cMax = 45;
  const nBins = 2 * cMax + 1;
  const modeHists = new Map<number, Int32Array>();
  const validModes: number[] = [];

  const texBlocks: number[] = [];
  for (let bIdx = 0; bIdx < nBlocks; bIdx++) {
    if (texturedMask[bIdx]) texBlocks.push(bIdx);
  }

  for (let m = 0; m < nModes; m++) {
    const hist = new Int32Array(nBins);
    const distinctNz = new Set<number>();
    let nzCount = 0;
    for (const bIdx of texBlocks) {
      const val = c2Modes[bIdx * nModes + m];
      if (Math.abs(val) <= cMax) {
        hist[val + cMax]++;
        if (val !== 0) {
          nzCount++;
          distinctNz.add(val);
        }
      }
    }
    if (nzCount >= 80 && distinctNz.size >= 6) {
      validModes.push(m);
      modeHists.set(m, hist);
    }
  }

  if (validModes.length < 4) {
    return { djpegDetected: false, dqLogLikelihoodGain: 0, estimatedPreWaQ1: null, launderedPatch: null };
  }

  let bestQ1: number | null = null;
  let bestGain = -Infinity;
  let bestPosModes = 0;
  const maxCandQ1 = Math.max(36, estimatedQ2 - 4);

  for (let candQ1 = 35; candQ1 <= maxCandQ1; candQ1++) {
    const q1Mat = ijgLumaDqtSpatial(candQ1);
    let totalLogLl = 0;
    let totalObs = 0;
    let evalModes = 0;
    let posModes = 0;
    for (const m of validModes) {
      const [u, v] = AC_MODES[m];
      const q1 = q1Mat[u * 8 + v];
      const q2 = q2Spatial[u * 8 + v];
      if (q1 <= q2 * 1.12) continue;
      const lut = buildDqLut(modeHists.get(m)!, q1, q2, cMax);
      let logSum = 0;
      let cnt = 0;
      for (const bIdx of texBlocks) {
        const val = c2Modes[bIdx * nModes + m];
        if (val !== 0 && Math.abs(val) <= cMax) {
          logSum += Math.log(lut[val + cMax]);
          cnt++;
        }
      }
      if (cnt > 0) {
        const g = logSum / cnt;
        totalLogLl += logSum;
        totalObs += cnt;
        evalModes++;
        if (g > 0.02) posModes++;
      }
    }
    if (evalModes < 4 || totalObs < 300) continue;
    const meanGain = totalLogLl / totalObs;
    if (meanGain > bestGain) {
      bestGain = meanGain;
      bestQ1 = candQ1;
      bestPosModes = posModes;
    }
  }

  const djpegDetected = bestQ1 !== null && bestGain >= 0.25 && bestPosModes >= 5;
  if (!djpegDetected || bestQ1 === null) {
    return {
      djpegDetected: false,
      dqLogLikelihoodGain: Number(Math.max(0, bestGain).toFixed(4)),
      estimatedPreWaQ1: null,
      launderedPatch: null,
    };
  }

  const q1Mat = ijgLumaDqtSpatial(bestQ1);
  const blockScores = new Float32Array(nBlocks);
  const texVals: number[] = [];

  for (const m of validModes) {
    const [u, v] = AC_MODES[m];
    const q1 = q1Mat[u * 8 + v];
    const q2 = q2Spatial[u * 8 + v];
    if (q1 <= q2 * 1.12) continue;
    const lut = buildDqLut(modeHists.get(m)!, q1, q2, cMax);
    for (let bIdx = 0; bIdx < nBlocks; bIdx++) {
      const rawVal = c2Modes[bIdx * nModes + m];
      if (rawVal === 0) continue;
      const clamped = Math.max(-cMax, Math.min(cMax, rawVal));
      blockScores[bIdx] += -Math.log(lut[clamped + cMax]);
    }
  }

  for (let bIdx = 0; bIdx < nBlocks; bIdx++) {
    if (texturedMask[bIdx]) texVals.push(blockScores[bIdx]);
  }
  texVals.sort((a, b) => a - b);
  const med = texVals[texVals.length >> 1] ?? 0;
  const absDevs = texVals.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  const mad = (absDevs[absDevs.length >> 1] ?? 0) * 1.4826 + 1e-6;

  const winB = Math.min(12, Math.max(6, Math.floor(Math.min(bh, bw) / 6)));
  let bestPatch: DjpegLaunderedPatch | null = null;
  let bestD = 0;

  for (let by = 0; by <= bh - winB; by += 3) {
    for (let bx = 0; bx <= bw - winB; bx += 3) {
      let sum = 0;
      let validCnt = 0;
      for (let dy = 0; dy < winB; dy++) {
        for (let dx = 0; dx < winB; dx++) {
          const idx = (by + dy) * bw + (bx + dx);
          if (texturedMask[idx]) {
            sum += blockScores[idx];
            validCnt++;
          }
        }
      }
      if (validCnt < Math.max(16, Math.floor((winB * winB) / 3))) continue;
      const wMean = sum / validCnt;
      const effectD = (wMean - med) / mad;
      if (med < -0.5 && wMean >= 3.0 && effectD >= 3.5 && effectD > bestD) {
        bestD = effectD;
        bestPatch = {
          xPx: bx * 8,
          yPx: by * 8,
          wPx: winB * 8,
          hPx: winB * 8,
          patchSqLogOdds: Number(wMean.toFixed(3)),
          bgDqMedianLogOdds: Number(med.toFixed(3)),
          effectSizeD: Number(effectD.toFixed(2)),
        };
      }
    }
  }

  return {
    djpegDetected: true,
    dqLogLikelihoodGain: Number(bestGain.toFixed(4)),
    estimatedPreWaQ1: bestQ1,
    launderedPatch: bestPatch,
    blockHeatmap: { bh, bw, scores: blockScores },
  };
}
