/**
 * Pure-TypeScript ISO-BMFF (MP4/MOV) & H.264 Bitstream Forensics.
 * 100% browser-local, 0 external dependencies, 0 network calls.
 *
 * Extracts container structure & pre-transcode compression ghosts even when
 * GPS (©xyz), creation_time, and camera tags are stripped:
 *   1. Top-level ISO-BMFF atoms (`ftyp`, `moov`, `free`, `mdat`) & brands.
 *   2. `mvhd` creation/modification UTC timestamps & duration.
 *   3. `hdlr` track handler strings & `avcC` H.264 profile/level + `ctts` B-frames.
 *   4. `mdat` unregistered SEI encoder string carving (`x264`, `x265`, `Lavc`, `OpenH264`).
 *   5. `stss` sync-sample keyframe interval (`G2`) + `stsz` inter-frame size FFT
 *      Double-GOP detector (recovers hidden pre-transcode GOP ghost `G1`).
 */

export interface Mp4BitstreamReport {
  isIsoBmff: boolean;
  topBoxes: string[];
  majorBrand: string | null;
  compatBrands: string[];
  mvhdCreationUtc: string | null;
  mvhdModUtc: string | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  avcProfile: number | null;
  avcProfileName: string | null;
  avcLevel: number | null;
  hasBFramesCtts: boolean;
  handlers: string[];
  seiEncoderHead: string | null;
  keyframeCount: number;
  secondaryGopG2: number | null;
  recoveredPreTranscodeGopG1: number | null;
  doubleGopZ: number;
}

const CONTAINER_BOXES = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "udta"]);
const MAC_EPOCH_OFFSET = 2082844800;

const AVC_PROFILE_NAMES: Record<number, string> = {
  66: "Baseline",
  77: "Main",
  88: "Extended",
  100: "High",
  110: "High 10",
  122: "High 4:2:2",
  244: "High 4:4:4",
};

function readFourCc(bytes: Uint8Array, pos: number): string {
  return String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
}

function readAsciiRange(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  const lim = Math.min(bytes.length, end);
  for (let i = start; i < lim; i++) {
    const ch = bytes[i];
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

/** In-place radix-2 Cooley-Tukey FFT on power-of-2 length arrays. */
function fftMagnitudeSpectrum(signal: Float64Array): Float64Array {
  let n = 1;
  while (n < signal.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < signal.length; i++) re[i] = signal[i];

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }

  const outLen = (n >> 1) + 1;
  const mag = new Float64Array(outLen);
  for (let i = 0; i < outLen; i++) {
    mag[i] = Math.hypot(re[i], im[i]);
  }
  return mag;
}

export function inspectMp4Bitstream(bytes: Uint8Array): Mp4BitstreamReport {
  const isIsoBmff =
    bytes.length >= 8 &&
    ["ftyp", "moov", "mdat", "free", "wide"].includes(readFourCc(bytes, 4));

  if (!isIsoBmff) {
    return {
      isIsoBmff: false,
      topBoxes: [],
      majorBrand: null,
      compatBrands: [],
      mvhdCreationUtc: null,
      mvhdModUtc: null,
      durationSec: null,
      width: null,
      height: null,
      avcProfile: null,
      avcProfileName: null,
      avcLevel: null,
      hasBFramesCtts: false,
      handlers: [],
      seiEncoderHead: null,
      keyframeCount: 0,
      secondaryGopG2: null,
      recoveredPreTranscodeGopG1: null,
      doubleGopZ: 0,
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const topBoxes: string[] = [];
  let majorBrand: string | null = null;
  const compatBrands: string[] = [];
  let mvhdCreationUtc: string | null = null;
  let mvhdModUtc: string | null = null;
  let durationSec: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let avcProfile: number | null = null;
  let avcLevel: number | null = null;
  let hasBFramesCtts = false;
  const handlers: string[] = [];
  let stssKeyframes: number[] = [];
  let stszVideoSizes: number[] = [];
  let mdatStart = -1;
  let mdatEnd = -1;

  let curTrackType: string | null = null;
  let curStss: number[] = [];
  let curStsz: number[] = [];
  let curCtts = false;

  const flushTrack = () => {
    if (curTrackType === "vide") {
      stssKeyframes = curStss;
      stszVideoSizes = curStsz;
      hasBFramesCtts = curCtts;
    }
  };

  const walk = (start: number, end: number, depth: number) => {
    let pos = start;
    while (pos + 8 <= end) {
      let sz = view.getUint32(pos, false);
      const bname = readFourCc(bytes, pos + 4);
      let hdr = 8;
      if (sz === 1) {
        if (pos + 16 > end) break;
        const hi = view.getUint32(pos + 8, false);
        const lo = view.getUint32(pos + 12, false);
        sz = hi * 0x100000000 + lo;
        hdr = 16;
      } else if (sz === 0) {
        sz = end - pos;
      }
      if (sz < hdr || pos + sz > end) break;

      if (depth === 0) topBoxes.push(bname);
      const p0 = pos + hdr;
      const p1 = pos + sz;
      const pLen = p1 - p0;

      if (bname === "trak") {
        curTrackType = null;
        curStss = [];
        curStsz = [];
        curCtts = false;
        walk(p0, p1, depth + 1);
        flushTrack();
      } else if (CONTAINER_BOXES.has(bname)) {
        walk(p0, p1, depth + 1);
      } else if (bname === "ftyp" && pLen >= 8) {
        majorBrand = readFourCc(bytes, p0);
        for (let off = p0 + 8; off + 4 <= Math.min(p1, p0 + 64); off += 4) {
          compatBrands.push(readFourCc(bytes, off));
        }
      } else if (bname === "mvhd" && pLen >= 20) {
        const ver = bytes[p0];
        let cMac = 0;
        let mMac = 0;
        let ts = 0;
        let dur = 0;
        if (ver === 0 && pLen >= 20) {
          cMac = view.getUint32(p0 + 4, false);
          mMac = view.getUint32(p0 + 8, false);
          ts = view.getUint32(p0 + 12, false);
          dur = view.getUint32(p0 + 16, false);
        } else if (ver === 1 && pLen >= 32) {
          cMac = view.getUint32(p0 + 4, false) * 0x100000000 + view.getUint32(p0 + 8, false);
          mMac = view.getUint32(p0 + 12, false) * 0x100000000 + view.getUint32(p0 + 16, false);
          ts = view.getUint32(p0 + 20, false);
          dur = view.getUint32(p0 + 24, false) * 0x100000000 + view.getUint32(p0 + 28, false);
        }
        if (ts > 0) durationSec = Number((dur / ts).toFixed(3));
        if (cMac > MAC_EPOCH_OFFSET) {
          mvhdCreationUtc = new Date((cMac - MAC_EPOCH_OFFSET) * 1000).toISOString();
        }
        if (mMac > MAC_EPOCH_OFFSET) {
          mvhdModUtc = new Date((mMac - MAC_EPOCH_OFFSET) * 1000).toISOString();
        }
      } else if (bname === "hdlr" && pLen >= 12) {
        const htype = readFourCc(bytes, p0 + 8);
        curTrackType = htype;
        if (pLen > 24) {
          const hname = readAsciiRange(bytes, p0 + 24, p1);
          if (hname) handlers.push(`${htype}:${hname}`);
        }
      } else if (bname === "stsd" && pLen >= 16 && curTrackType === "vide") {
        const entryLen = view.getUint32(p0 + 8, false);
        const eStart = p0 + 8;
        const eEnd = Math.min(p1, eStart + entryLen);
        if (eEnd - eStart >= 40) {
          const wc = view.getUint16(eStart + 32, false);
          const hc = view.getUint16(eStart + 34, false);
          if (wc > 0 && hc > 0) {
            width = wc;
            height = hc;
          }
          let sub = eStart + 86;
          while (sub + 8 <= eEnd) {
            const ssz = view.getUint32(sub, false);
            const stype = readFourCc(bytes, sub + 4);
            if (ssz < 8 || sub + ssz > eEnd) break;
            if (stype === "avcC" && ssz >= 12) {
              avcProfile = bytes[sub + 9];
              avcLevel = bytes[sub + 11];
            }
            sub += ssz;
          }
        }
      } else if (bname === "stss" && pLen >= 8) {
        const cnt = view.getUint32(p0 + 4, false);
        const lim = Math.min(cnt, Math.floor((pLen - 8) / 4));
        curStss = [];
        for (let k = 0; k < lim; k++) {
          curStss.push(view.getUint32(p0 + 8 + 4 * k, false));
        }
      } else if (bname === "stsz" && pLen >= 12) {
        const fixedSz = view.getUint32(p0 + 4, false);
        const cnt = view.getUint32(p0 + 8, false);
        if (fixedSz === 0) {
          const lim = Math.min(cnt, Math.floor((pLen - 12) / 4), 20000);
          curStsz = [];
          for (let k = 0; k < lim; k++) {
            curStsz.push(view.getUint32(p0 + 12 + 4 * k, false));
          }
        }
      } else if (bname === "ctts" && pLen >= 8) {
        curCtts = view.getUint32(p0 + 4, false) > 0;
      } else if (bname === "mdat" && mdatStart === -1) {
        mdatStart = p0;
        mdatEnd = Math.min(p1, p0 + 131072);
      }

      pos += sz;
    }
  };

  walk(0, bytes.length, 0);

  // Carve unregistered SEI encoder signature from first 128 KB of mdat
  let seiEncoderHead: string | null = null;
  if (mdatStart >= 0 && mdatEnd > mdatStart) {
    let latin = "";
    for (let i = mdatStart; i < mdatEnd; i++) latin += String.fromCharCode(bytes[i]);
    for (const marker of ["x264 - core ", "x265 (build ", "Lavc", "OpenH264"]) {
      const idx = latin.indexOf(marker);
      if (idx !== -1) {
        const nullIdx = latin.indexOf("\0", idx);
        const end = nullIdx !== -1 && nullIdx < idx + 240 ? nullIdx : Math.min(latin.length, idx + 110);
        seiEncoderHead = latin.slice(idx, end).trim();
        break;
      }
    }
  }

  // stss GOP interval median (G2)
  const gopIntervals: number[] = [];
  for (let i = 0; i < stssKeyframes.length - 1; i++) {
    gopIntervals.push(stssKeyframes[i + 1] - stssKeyframes[i]);
  }
  gopIntervals.sort((a, b) => a - b);
  const secondaryGopG2 =
    gopIntervals.length > 0 ? gopIntervals[gopIntervals.length >> 1] : null;

  // stsz inter-frame size FFT Double-GOP detector
  let recoveredPreTranscodeGopG1: number | null = null;
  let doubleGopZ = 0;
  if (stszVideoSizes.length >= 90 && secondaryGopG2 && secondaryGopG2 >= 15) {
    const kfSet = new Set(stssKeyframes.map((k) => k - 1));
    const pOnly = stszVideoSizes.filter((_, i) => !kfSet.has(i)).sort((a, b) => a - b);
    if (pOnly.length > 0) {
      const medP = pOnly[pOnly.length >> 1];
      const pRes = stszVideoSizes.map((s, i) => (kfSet.has(i) ? medP : s));
      const nHp = pRes.length - 1;
      const hp = new Float64Array(nHp);
      let meanHp = 0;
      for (let i = 0; i < nHp; i++) {
        const next = i + 1 < nHp ? pRes[i + 1] : pRes[0];
        const v = Math.max(0, pRes[i + 1] - 0.5 * (pRes[i] + next));
        hp[i] = v;
        meanHp += v;
      }
      meanHp /= nHp;
      for (let i = 0; i < nHp; i++) hp[i] -= meanHp;

      const spec = fftMagnitudeSpectrum(hp);
      let fftN = 1;
      while (fftN < hp.length) fftN <<= 1;

      const validBins: number[] = [];
      const candVals: number[] = [];
      for (let bIdx = 2; bIdx < spec.length - 1; bIdx++) {
        const freq = bIdx / fftN;
        const period = 1 / freq;
        if (period < 8 || period > 90) continue;
        const ratio = secondaryGopG2 / period;
        if (Math.abs(ratio - Math.round(ratio)) < 0.08) continue;
        validBins.push(bIdx);
        candVals.push(spec[bIdx]);
      }

      if (validBins.length > 0) {
        let bestPos = 0;
        for (let i = 1; i < candVals.length; i++) {
          if (candVals[i] > candVals[bestPos]) bestPos = i;
        }
        const sorted = [...candVals].sort((a, b) => a - b);
        const medSpec = sorted[sorted.length >> 1] + 1e-6;
        const devs = sorted.map((v) => Math.abs(v - medSpec)).sort((a, b) => a - b);
        const madSpec = (devs[devs.length >> 1] ?? 0) * 1.4826 + 1e-6;
        const z = (candVals[bestPos] - medSpec) / madSpec;
        if (z >= 5.5) {
          const peakPeriod = fftN / validBins[bestPos];
          recoveredPreTranscodeGopG1 = Math.round(peakPeriod);
          doubleGopZ = Number(z.toFixed(2));
        }
      }
    }
  }

  return {
    isIsoBmff: true,
    topBoxes,
    majorBrand,
    compatBrands,
    mvhdCreationUtc,
    mvhdModUtc,
    durationSec,
    width,
    height,
    avcProfile,
    avcProfileName: avcProfile !== null ? (AVC_PROFILE_NAMES[avcProfile] ?? `Profile ${avcProfile}`) : null,
    avcLevel,
    hasBFramesCtts,
    handlers,
    seiEncoderHead,
    keyframeCount: stssKeyframes.length,
    secondaryGopG2,
    recoveredPreTranscodeGopG1,
    doubleGopZ,
  };
}
