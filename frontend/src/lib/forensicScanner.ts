import * as XLSX from "xlsx";
import type { EvidenceFile, EvidencePointer, Finding, TimelineEvent } from "@/lib/types";
import { runLocalOcrOnImage } from "@/lib/ocrScanner";
import { classifyHinglishIntent } from "@/lib/semanticAi";
import {
  scanPdfStreamForHiddenText,
  scanTextForFirewallAlerts,
  type FirewallAlert,
} from "@/lib/evidenceFirewall";
import { detectAiProvenance } from "@/lib/aiProvenance";
import { inspectJpegBitstream } from "@/lib/jpegForensics";
import { inspectMp4Bitstream, type Mp4BitstreamReport } from "@/lib/mp4Forensics";
import { analyzeImagePixels } from "@/lib/pixelForensics";
import {
  decodeTextSmart,
  detectDelimiter,
  extractNumericRrn,
  isFooterOrTotalRow,
  MAX_EVENTS_PER_LARGE_SHEET,
  maybeDecodeExcelSerialDate,
  normalizePhone,
  parseIndianTimestampToUtc,
} from "@/lib/spreadsheetUtils";
import { readZipEntries } from "@/lib/zipUnpacker";
import { parseEmailEml } from "@/lib/emailParser";
import { parseStructuredLog } from "@/lib/structuredLogParser";
import { extractDocxText } from "@/lib/docxParser";
import { inspectSvgContent, looksLikeSvg } from "@/lib/svgForensics";

export interface RawArtifactInput {
  name: string;
  bytes: Uint8Array;
  objectUrl?: string;
}

export interface BankLedgerEntry {
  utr: string;
  amountInr: number;
  fileId: string;
  fileName: string;
  sha256: string;
  locator: string;
  rawExcerpt: string;
}

export interface PcmEnfAnalysis {
  reliable: boolean;
  gridFamilyHz: 50 | 60 | null;
  harmonicUsedHz: number;
  snrDbMedian: number;
  timesSec: number[];
  freqsHz50Scale: number[];
  splices: Array<{ cutSec: number; deltaHz: number; beforeHz: number; afterHz: number }>;
  activeLeakWindows: Array<{ startSec: number; endSec: number; reason: string }>;
}

export interface VideoContainerReport {
  gpsCoordinates: string | null;
  gpsByteOffset: number | null;
  hasGpsAtom: boolean;
  encoderSignatures: string[];
  gpsStrippedByPlatform: boolean;
  bitstream?: Mp4BitstreamReport;
}

export interface BatchScanResult {
  files: EvidenceFile[];
  events: TimelineEvent[];
  findings: Finding[];
  enfTracesByFileId: Record<string, PcmEnfAnalysis>;
  videoReportsByFileId: Record<string, VideoContainerReport>;
  expandedBytesByFileId?: Record<string, Uint8Array>;
}

const UTR_RE = /\b(UTR[A-Z0-9]{6,16})\b/i;
const INR_RE = /(?:₹|INR|Rs\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)\s*(k|hazar|hazaar|lakh|lac|crore|cr)?\b/i;
const SHORTHAND_INR_RE = /\b([0-9]+(?:\.[0-9]+)?)\s*(hazar|hazaar|lakh|lac|crore|cr)\b/i;
const SLANG_RE = /\b([0-9]+(?:\.[0-9]+)?)\s*(peti|khoka)\b/i;
const WA_LINE_RE =
  /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)\]?\s*(?:-\s*)?([^:]+):\s+(.*)$/i;

const UNIT_SCALE: Record<string, number> = {
  k: 1_000,
  hazar: 1_000,
  hazaar: 1_000,
  lakh: 100_000,
  lac: 100_000,
  crore: 10_000_000,
  cr: 10_000_000,
};

const SLANG_SCALE: Record<string, number> = {
  peti: 100_000,
  khoka: 10_000_000,
};

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function extractInr(text: string): number | null {
  const m = INR_RE.exec(text);
  if (m) {
    const base = Number(m[1].replace(/,/g, ""));
    const mult = m[2] ? UNIT_SCALE[m[2].toLowerCase()] ?? 1 : 1;
    return Number.isFinite(base) ? base * mult : null;
  }
  const m2 = SHORTHAND_INR_RE.exec(text);
  if (m2) {
    const base = Number(m2[1]);
    return Number.isFinite(base) ? base * (UNIT_SCALE[m2[2].toLowerCase()] ?? 1) : null;
  }
  return null;
}

export function extractCodedSlang(text: string): { phrase: string; candidateInr: number } | null {
  const m = SLANG_RE.exec(text);
  if (!m) return null;
  const qty = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (!Number.isFinite(qty) || !(unit in SLANG_SCALE)) return null;
  return { phrase: `${m[1]} ${unit}`, candidateInr: qty * SLANG_SCALE[unit] };
}

export function extractUtr(text: string): string | null {
  const m = UTR_RE.exec(text);
  return m ? m[1].toUpperCase() : null;
}

function decodeUtf8(bytes: Uint8Array, maxBytes?: number): string {
  const slice = maxBytes ? bytes.subarray(0, maxBytes) : bytes;
  return new TextDecoder("utf-8", { fatal: false }).decode(slice);
}

function decodeLatin1(bytes: Uint8Array, maxBytes?: number): string {
  const slice = maxBytes ? bytes.subarray(0, maxBytes) : bytes;
  return new TextDecoder("latin1").decode(slice);
}

function isExcelFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".ods");
}

function isDelimitedTextFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith(".csv") || lower.endsWith(".tsv");
}

type SheetRole =
  | "CDR_CSV"
  | "BANK_CSV"
  | "GRID_LOG"
  | "WHATSAPP_TXT"
  | "IPDR_CSV"
  | "SDR_CSV"
  | "TOWER_DUMP_CSV"
  | "NCRP_CSV"
  | "GENERIC_SHEET";

interface ParsedSheet {
  sheetName: string;
  role: SheetRole;
  rawCsv: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  nonEmptyLineCount: number;
}

function classifySheetContent(
  fileName: string,
  sheetName: string,
  csvText: string,
  headers: string[] = []
): SheetRole {
  const lowerFile = fileName.toLowerCase();
  const lowerSheet = sheetName.toLowerCase();
  const headerBlob = headers.join(" ").toLowerCase();
  const lines = csvText.split(/\r?\n/);
  const headSample = lines.slice(0, 30).join(" ").toLowerCase();
  const structuralBlob = `${lowerSheet} ${headerBlob || headSample}`;

  if (
    headerBlob.includes("grid_freq") ||
    headSample.includes("grid_freq") ||
    (lowerSheet.includes("grid") && headSample.includes("hz"))
  ) {
    return "GRID_LOG";
  }
  if (
    /(whatsapp|chat|message|sms|transcript)/.test(lowerSheet) ||
    lines.slice(0, 40).some((ln) => WA_LINE_RE.test(ln.trim()))
  ) {
    return "WHATSAPP_TXT";
  }
  if (
    /(ipdr)/.test(lowerSheet) ||
    (/(src[ _-]?ip|source[ _-]?ip|nat[ _-]?ip|public[ _-]?ip)/.test(structuralBlob) &&
      /(dst[ _-]?ip|dest[ _-]?ip|destination[ _-]?ip|src[ _-]?port|nat[ _-]?port|bytes)/.test(structuralBlob))
  ) {
    return "IPDR_CSV";
  }
  if (
    /(acknowledg(e)?ment|disputed[ _-]?amount|lien[ _-]?amount|layer[ _-]?1|bene(ficiary)?[ _-]?account|ncrp|1930)/.test(
      structuralBlob
    )
  ) {
    return "NCRP_CSV";
  }
  if (
    /(sdr|caf|subscriber)/.test(lowerSheet) ||
    (/(subscriber[ _-]?name|father[ _-]?name|activation[ _-]?date|alt(ernate)?[ _-]?phone|kyc)/.test(structuralBlob) &&
      /(mobile|msisdn|number|imei|address)/.test(structuralBlob))
  ) {
    return "SDR_CSV";
  }
  if (
    /(tower[ _-]?dump)/.test(lowerSheet) ||
    /(tower[ _-]?dump)/.test(lowerFile)
  ) {
    return "TOWER_DUMP_CSV";
  }
  if (
    /(calling|called|b[ _-]?party|a[ _-]?party|target[ _-]?no|call[ _-]?timestamp|duration[ _-]?sec|\bdurs?\b|\bdurn\b|imei|imsi|cell[ _-]?id|ecgi|tower|cgi|call[ _-]?log)/.test(
      structuralBlob
    ) ||
    /(cdr|call|tower|cell)/.test(lowerSheet)
  ) {
    return "CDR_CSV";
  }
  if (
    /(amount|debit|credit|withdrawal|deposit|utr|balance|narration|transaction|ifsc|upi|payee|ledger)/.test(
      structuralBlob
    ) ||
    /(bank|txn|transaction|statement|ledger|upi|payment)/.test(lowerSheet)
  ) {
    return "BANK_CSV";
  }
  if (lowerFile.includes("cdr") && /(date|time|number|phone|dur)/.test(structuralBlob)) {
    return "CDR_CSV";
  }
  return "GENERIC_SHEET";
}

function parseAllSpreadsheetSheets(fileName: string, bytes: Uint8Array): ParsedSheet[] {
  if (!isExcelFile(fileName)) {
    const rawCsv = decodeTextSmart(bytes);
    const parsed = parseCsvWithHeaders(rawCsv);
    const nonEmptyLineCount = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    return [
      {
        sheetName: "Sheet1",
        role: classifySheetContent(fileName, "Sheet1", rawCsv, parsed.headers),
        rawCsv,
        headers: parsed.headers,
        rows: parsed.rows,
        nonEmptyLineCount,
      },
    ];
  }

  try {
    const wb = XLSX.read(bytes, { type: "array", raw: false });
    const sheets: ParsedSheet[] = [];
    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;
      const rawCsv = XLSX.utils.sheet_to_csv(ws);
      const nonEmptyLineCount = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
      if (nonEmptyLineCount === 0) continue;
      const parsed = parseCsvWithHeaders(rawCsv);
      sheets.push({
        sheetName,
        role: classifySheetContent(fileName, sheetName, rawCsv, parsed.headers),
        rawCsv,
        headers: parsed.headers,
        rows: parsed.rows,
        nonEmptyLineCount,
      });
    }
    return sheets;
  } catch {
    return [];
  }
}

export function classifyArtifact(fileName: string, bytes: Uint8Array): EvidenceFile["source_type"] | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf") || decodeLatin1(bytes, 8).startsWith("%PDF")) return "PDF_DOC";
  if (lower.endsWith(".docx")) return "DOCX_DOC";
  if (lower.endsWith(".zip")) return "ARCHIVE_ZIP";
  if (lower.endsWith(".eml")) return "EMAIL_EML";
  if (lower.endsWith(".json") || lower.endsWith(".jsonl") || lower.endsWith(".xml")) return "STRUCTURED_LOG";
  if (lower.endsWith(".wav")) return "AUDIO_WAV";
  if (lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".webm")) return "VIDEO_MP4";
  if (
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".webp") ||
    lower.endsWith(".bmp") ||
    lower.endsWith(".svg") ||
    looksLikeSvg(fileName, decodeTextSmart(bytes, 512))
  ) {
    return "IMAGE";
  }
  if (isDelimitedTextFile(lower) || isExcelFile(lower)) {
    const sheets = parseAllSpreadsheetSheets(fileName, bytes);
    if (sheets.length === 0) {
      return isExcelFile(lower) ? "BANK_CSV" : null;
    }
    const roles = new Set(sheets.map((s) => s.role));
    if (roles.has("GRID_LOG")) return "GRID_LOG";
    if (roles.has("IPDR_CSV")) return "IPDR_CSV";
    if (roles.has("NCRP_CSV")) return "NCRP_CSV";
    if (roles.has("SDR_CSV")) return "SDR_CSV";
    if (roles.has("TOWER_DUMP_CSV")) return "TOWER_DUMP_CSV";
    if (roles.has("CDR_CSV")) return "CDR_CSV";
    if (roles.has("BANK_CSV")) return "BANK_CSV";
    if (roles.has("WHATSAPP_TXT")) return "WHATSAPP_TXT";
    return isExcelFile(lower) ? (lower.includes("cdr") ? "CDR_CSV" : "BANK_CSV") : null;
  }
  if (lower.endsWith(".txt")) {
    const headLines = decodeUtf8(bytes, 4096).split(/\r?\n/);
    if (headLines.some((ln) => WA_LINE_RE.test(ln.trim()))) return "WHATSAPP_TXT";
    if (headLines.some((ln) => ln.trim().length > 0)) return "WHATSAPP_TXT";
    return null;
  }
  return null;
}

function pickField(row: Record<string, string>, patterns: RegExp[]): string {
  const keys = Object.keys(row);
  for (const pat of patterns) {
    for (const k of keys) {
      if (pat.test(k) && row[k]?.trim()) {
        return row[k].trim();
      }
    }
  }
  return "";
}

function parseCsvWithHeaders(text: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { headers: [], rows: [] };
  const delim = detectDelimiter(text);
  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  // Smart header-row detector: skips telecom/bank metadata banner rows at top of Excel sheets
  let headerIdx = 0;
  let bestScore = -1;
  const headerRe =
    /(calling|called|b[ _-]?party|a[ _-]?party|target|call[ _-]?date|call[ _-]?time|timestamp|duration|\bdurs?\b|\bdurn\b|imei|imsi|cell|ecgi|tower|service|call[ _-]?type|amount|debit|credit|withdrawal|deposit|utr|rrn|ref|balance|narration|particular|description|date|grid_freq|sender|message|name|phone|number|src[ _-]?ip|dst[ _-]?ip|subscriber|acknowledg)/;
  const scanLimit = Math.min(lines.length, 30);
  for (let i = 0; i < scanLimit; i++) {
    const cols = splitLine(lines[i]);
    const nonEmpty = cols.filter((c) => c.length > 0).length;
    if (nonEmpty < 2) continue;
    const kwHits = cols.filter((c) => headerRe.test(c.toLowerCase())).length;
    const score = kwHits * 10 + nonEmpty;
    if (kwHits >= 1 && score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  const headers = splitLine(lines[headerIdx]).map((h) => h.toLowerCase().trim());
  const rows: Array<Record<string, string>> = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    if (isFooterOrTotalRow(cols)) continue;
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) rec[h] = cols[idx] ?? "";
    });
    rows.push(rec);
  }
  return { headers: headers.filter(Boolean), rows };
}

function extractPdfOperatorsText(raw: string): string {
  const parts: string[] = [];
  for (const m of raw.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g)) {
    parts.push(m[1].replace(/\\([()\\])/g, "$1"));
  }
  for (const m of raw.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
    for (const s of m[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
      parts.push(s[1].replace(/\\([()\\])/g, "$1"));
    }
  }
  return parts.join(" ");
}

/** Inspect PDF text streams + /FlateDecode streams and run Evidence Firewall checks. */
export async function inspectPdfNativeWithFirewall(
  bytes: Uint8Array
): Promise<{ text: string; firewallAlerts: FirewallAlert[] }> {
  const latin1 = decodeLatin1(bytes);
  const rawText = extractPdfOperatorsText(latin1);
  const chunks: string[] = [rawText];
  const firewallAlerts: FirewallAlert[] = [
    ...scanPdfStreamForHiddenText(latin1, "pdf:raw_stream"),
  ];

  if (typeof DecompressionStream !== "undefined") {
    let idx = 0;
    let streams = 0;
    while (idx < latin1.length && streams < 24) {
      const sStart = latin1.indexOf("stream", idx);
      if (sStart < 0) break;
      const header = latin1.slice(Math.max(0, sStart - 220), sStart);
      let dataStart = sStart + 6;
      if (latin1[dataStart] === "\r" && latin1[dataStart + 1] === "\n") dataStart += 2;
      else if (latin1[dataStart] === "\n" || latin1[dataStart] === "\r") dataStart += 1;
      const sEnd = latin1.indexOf("endstream", dataStart);
      if (sEnd < 0) break;
      idx = sEnd + 9;
      if (!/\/FlateDecode/i.test(header)) continue;
      streams++;
      try {
        const slice = bytes.subarray(dataStart, sEnd);
        const ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) as ArrayBuffer;
        const ds = new DecompressionStream("deflate");
        const stream = new Blob([ab]).stream().pipeThrough(ds);
        const outBuf = await new Response(stream).arrayBuffer();
        const inflated = decodeLatin1(new Uint8Array(outBuf));
        firewallAlerts.push(...scanPdfStreamForHiddenText(inflated, `pdf:flate_stream_${streams}`));
        const txt = extractPdfOperatorsText(inflated);
        if (txt.trim()) chunks.push(txt);
      } catch {
        // Skip non-standard or corrupted compressed stream safely
      }
    }
  }

  const fullText = chunks.join(" ");
  firewallAlerts.push(...scanTextForFirewallAlerts(fullText, "pdf:text_stream"));

  const deduped: FirewallAlert[] = [];
  const seen = new Set<string>();
  for (const a of firewallAlerts) {
    const key = `${a.attack_type}::${a.locator}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(a);
    }
  }
  return { text: fullText, firewallAlerts: deduped };
}

/** Inflate /FlateDecode PDF streams using built-in Web/Node DecompressionStream (0 deps). */
export async function extractPdfTextNative(bytes: Uint8Array): Promise<string> {
  const { text } = await inspectPdfNativeWithFirewall(bytes);
  return text;
}

function parsePdfDateDeltaHours(latin1: string): number | null {
  const cMatch = /\/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(latin1);
  const mMatch = /\/ModDate\s*\(D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(latin1);
  if (!cMatch || !mMatch) return null;
  const toMs = (m: RegExpExecArray) =>
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number(((toMs(mMatch) - toMs(cMatch)) / 3_600_000).toFixed(2));
}

export function inspectVideoBytes(bytes: Uint8Array): VideoContainerReport {
  const head = decodeLatin1(bytes, Math.min(bytes.length, 2_097_152));
  const tail =
    bytes.length > 2_097_152
      ? decodeLatin1(bytes.subarray(Math.max(0, bytes.length - 262_144)))
      : "";
  const combined = head + "||" + tail;
  const gpsMatch = /([+-]\d{2,3}\.\d{3,8})([+-]\d{2,3}\.\d{3,8})/.exec(combined);
  const gpsCoordinates = gpsMatch ? `${gpsMatch[1]},${gpsMatch[2]}` : null;
  const gpsByteOffset = gpsMatch ? gpsMatch.index : null;
  const lower = combined.toLowerCase();

  const checks: Array<[string, string]> = [
    ["whatsapp", "WhatsApp Transcoder"],
    ["instagram", "Instagram Re-encoder"],
    ["capcut", "CapCut Video Editor"],
    ["premiere", "Adobe Premiere"],
    ["handbrake", "HandBrake"],
    ["lavf", "FFmpeg/Lavf"],
  ];
  const bitstream = inspectMp4Bitstream(bytes);
  const encoderSignatures = checks.filter(([tok]) => lower.includes(tok)).map(([, label]) => label);
  if (bitstream.seiEncoderHead && bitstream.seiEncoderHead.toLowerCase().includes("x264")) {
    encoderSignatures.push("x264 Bitstream SEI");
  }
  const hasGpsAtom = combined.includes("\xa9xyz") || lower.includes("loci") || gpsCoordinates !== null;
  const gpsStrippedByPlatform =
    !gpsCoordinates &&
    encoderSignatures.some((e) =>
      ["WhatsApp Transcoder", "Instagram Re-encoder", "FFmpeg/Lavf", "x264 Bitstream SEI"].includes(e)
    );

  return {
    gpsCoordinates,
    gpsByteOffset,
    hasGpsAtom,
    encoderSignatures: encoderSignatures.length > 0 ? encoderSignatures : ["Native Camera Container"],
    gpsStrippedByPlatform,
    bitstream,
  };
}

export function matchEnfToGridTs(
  traceFreqs: number[],
  gridFreqs: number[],
  gridTimestamps: string[],
  minCorrR = 0.75,
  segmentStartSec = 0
): {
  matched: boolean;
  matchedStartIso: string | null;
  correlationR: number;
  offsetSec: number | null;
  zScore: number | null;
} {
  const m = traceFreqs.length;
  if (m < 15 || gridFreqs.length < m) {
    return { matched: false, matchedStartIso: null, correlationR: 0, offsetSec: null, zScore: null };
  }

  let meanS = 0;
  for (let i = 0; i < m; i++) meanS += traceFreqs[i];
  meanS /= m;
  let normS = 0;
  const segC = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    segC[i] = traceFreqs[i] - meanS;
    normS += segC[i] * segC[i];
  }
  normS = Math.sqrt(normS);
  if (normS < 1e-9) {
    return { matched: false, matchedStartIso: null, correlationR: 0, offsetSec: null, zScore: null };
  }

  let bestR = -1;
  let bestIdx = 0;
  const allR: number[] = [];
  const maxIdx = gridFreqs.length - m;
  for (let idx = 0; idx <= maxIdx; idx++) {
    let meanW = 0;
    for (let j = 0; j < m; j++) meanW += gridFreqs[idx + j];
    meanW /= m;
    let dot = 0;
    let normW = 0;
    for (let j = 0; j < m; j++) {
      const dw = gridFreqs[idx + j] - meanW;
      dot += segC[j] * dw;
      normW += dw * dw;
    }
    normW = Math.sqrt(normW);
    if (normW < 1e-9) continue;
    const r = dot / (normS * normW);
    allR.push(r);
    if (r > bestR) {
      bestR = r;
      bestIdx = idx;
    }
  }

  let zScore: number | null = null;
  if (allR.length >= 5) {
    const meanR = allR.reduce((acc, v) => acc + v, 0) / allR.length;
    const variance = allR.reduce((acc, v) => acc + (v - meanR) * (v - meanR), 0) / allR.length;
    const sd = Math.sqrt(variance);
    if (sd > 1e-9) zScore = Number(((bestR - meanR) / sd).toFixed(2));
  }

  const roundedR = Number(bestR.toFixed(4));
  if (bestR < minCorrR) {
    return { matched: false, matchedStartIso: null, correlationR: roundedR, offsetSec: null, zScore };
  }
  const rawMatchTs = gridTimestamps[bestIdx] ?? null;
  let adjustedIso = rawMatchTs;
  if (rawMatchTs && segmentStartSec > 0) {
    const ms = Date.parse(rawMatchTs);
    if (Number.isFinite(ms)) {
      adjustedIso = new Date(ms - segmentStartSec * 1000).toISOString();
    }
  }
  return {
    matched: true,
    matchedStartIso: adjustedIso,
    correlationR: roundedR,
    offsetSec: bestIdx,
    zScore,
  };
}

/** Exact single-bin Goertzel power at targetHz for real-valued windowed frame. */
function goertzelPower(frame: Float32Array, sampleRate: number, targetHz: number): number {
  const n = frame.length;
  const omega = (2 * Math.PI * targetHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    // Hann window reduces spectral leakage
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    s0 = frame[i] * w + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(1e-18, s1 * s1 + s2 * s2 - coeff * s1 * s2);
}

/** Run 50/100/150 Hz vs 60/120/180 Hz ENF extraction & splice detection on mono PCM samples. */
export function analyzePcmSamples(samples: Float32Array, sampleRate: number): PcmEnfAnalysis {
  const winSec = samples.length >= sampleRate * 18 ? 8 : 4;
  const stepSec = 1;
  const winLen = Math.floor(winSec * sampleRate);
  const stepLen = Math.max(1, Math.floor(stepSec * sampleRate));

  if (samples.length < winLen + stepLen * 4 || sampleRate < 400) {
    return {
      reliable: false,
      gridFamilyHz: null,
      harmonicUsedHz: 50,
      snrDbMedian: 0,
      timesSec: [],
      freqsHz50Scale: [],
      splices: [],
      activeLeakWindows: [],
    };
  }

  const allCandidates: Array<{ family: 50 | 60; harmonic: number; mult: number }> = [
    { family: 50, harmonic: 50, mult: 1 },
    { family: 50, harmonic: 100, mult: 2 },
    { family: 50, harmonic: 150, mult: 3 },
    { family: 50, harmonic: 200, mult: 4 },
    { family: 60, harmonic: 60, mult: 1 },
    { family: 60, harmonic: 120, mult: 2 },
  ];
  const candidates = allCandidates.filter((c) => c.harmonic < sampleRate * 0.45);

  let bestCand = candidates[0];
  let bestMedianSnr = -99;
  let bestTimes: number[] = [];
  let bestFreqsNormalized: number[] = [];
  let bestWindowSnrs: number[] = [];

  const maxFrames = Math.min(900, Math.floor((samples.length - winLen) / stepLen) + 1);
  const hann = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
  }

  const goertzelWindowed = (frame: Float32Array, mean: number, targetHz: number): number => {
    const omega = (2 * Math.PI * targetHz) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < winLen; i++) {
      s0 = (frame[i] - mean) * hann[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return Math.max(1e-18, s1 * s1 + s2 * s2 - coeff * s1 * s2);
  };

  for (const cand of candidates) {
    const times: number[] = [];
    const freqs: number[] = [];
    const snrs: number[] = [];
    const span = 0.35 * cand.mult;
    const gridPts = 43;
    const noiseOffsets = [-2.2, -1.6, -1.0, 1.0, 1.6, 2.2];

    for (let fIdx = 0; fIdx < maxFrames; fIdx++) {
      const start = fIdx * stepLen;
      const frame = samples.subarray(start, start + winLen);
      let mean = 0;
      for (let i = 0; i < winLen; i++) mean += frame[i];
      mean /= winLen;

      let peakP = -1;
      let peakIdx = 9;
      const powers: number[] = [];

      for (let g = 0; g < gridPts; g++) {
        const hz = cand.harmonic - span + (2 * span * g) / (gridPts - 1);
        const p = goertzelWindowed(frame, mean, hz);
        powers.push(p);
        if (p > peakP) {
          peakP = p;
          peakIdx = g;
        }
      }

      let refinedHz = cand.harmonic - span + (2 * span * peakIdx) / (gridPts - 1);
      if (peakIdx > 0 && peakIdx < gridPts - 1) {
        const a = Math.log(powers[peakIdx - 1]);
        const b = Math.log(powers[peakIdx]);
        const c = Math.log(powers[peakIdx + 1]);
        const denom = a - 2 * b + c;
        if (Math.abs(denom) > 1e-12) {
          const delta = (0.5 * (a - c)) / denom;
          const stepHz = (2 * span) / (gridPts - 1);
          refinedHz += Math.max(-0.5, Math.min(0.5, delta)) * stepHz;
        }
      }

      const noiseBins = noiseOffsets
        .map((off) => goertzelWindowed(frame, mean, cand.harmonic + off))
        .sort((a, b) => a - b);
      const noiseMed = 0.5 * (noiseBins[2] + noiseBins[3]);
      const snrDb = 10 * Math.log10(peakP / Math.max(1e-18, noiseMed));
      snrs.push(snrDb);
      times.push(Number((start / sampleRate + winSec / 2).toFixed(2)));
      freqs.push(Number((refinedHz / cand.mult).toFixed(5)));
    }

    const sortedSnr = [...snrs].sort((a, b) => a - b);
    const med = sortedSnr[Math.floor(sortedSnr.length / 2)] ?? 0;
    if (med > bestMedianSnr) {
      bestMedianSnr = med;
      bestCand = cand;
      bestTimes = times;
      bestFreqsNormalized = freqs;
      bestWindowSnrs = snrs;
    }
  }

  const reliable = bestMedianSnr >= 6.5;
  const splices: PcmEnfAnalysis["splices"] = [];
  const stepSpan = 4;
  if (reliable && bestFreqsNormalized.length > 2 * stepSpan + 8) {
    const median4 = (a: number, b: number, c: number, d: number): number => {
      const s = [a, b, c, d].sort((x, y) => x - y);
      return 0.5 * (s[1] + s[2]);
    };
    const nF = bestFreqsNormalized.length;
    const diffs = new Float64Array(nF);
    const beforeMeds = new Float64Array(nF);
    const afterMeds = new Float64Array(nF);
    const validDiffs: number[] = [];

    for (let i = 3; i <= nF - stepSpan - 4; i++) {
      const bm = median4(
        bestFreqsNormalized[i - 3],
        bestFreqsNormalized[i - 2],
        bestFreqsNormalized[i - 1],
        bestFreqsNormalized[i]
      );
      const am = median4(
        bestFreqsNormalized[i + stepSpan],
        bestFreqsNormalized[i + stepSpan + 1],
        bestFreqsNormalized[i + stepSpan + 2],
        bestFreqsNormalized[i + stepSpan + 3]
      );
      const d = Math.abs(am - bm);
      diffs[i] = d;
      beforeMeds[i] = bm;
      afterMeds[i] = am;
      validDiffs.push(d);
    }

    if (validDiffs.length > 4) {
      const sortedDiffs = [...validDiffs].sort((a, b) => a - b);
      const med = sortedDiffs[Math.floor(sortedDiffs.length / 2)] ?? 0;
      const absDevs = validDiffs.map((d) => Math.abs(d - med)).sort((a, b) => a - b);
      const mad = (absDevs[Math.floor(absDevs.length / 2)] ?? 0) + 1e-6;
      const thresh = Math.max(0.042, 6.0 * mad);

      let i = 3;
      const endLim = nF - stepSpan - 4;
      while (i <= endLim) {
        if (diffs[i] >= thresh) {
          const winEnd = Math.min(endLim, i + 7);
          let peakI = i;
          for (let k = i; k <= winEnd; k++) {
            if (diffs[k] > diffs[peakI]) peakI = k;
          }
          const cutSec = Number((0.5 * (bestTimes[peakI] + bestTimes[peakI + stepSpan])).toFixed(2));
          splices.push({
            cutSec,
            deltaHz: Number(diffs[peakI].toFixed(4)),
            beforeHz: Number(beforeMeds[peakI].toFixed(4)),
            afterHz: Number(afterMeds[peakI].toFixed(4)),
          });
          i = peakI + 10;
        } else {
          i += 1;
        }
      }
    }
  }

  // Build contiguous high-SNR indoor power-grid leak windows
  const activeLeakWindows: PcmEnfAnalysis["activeLeakWindows"] = [];
  let winStart: number | null = null;
  for (let i = 0; i < bestWindowSnrs.length; i++) {
    if (bestWindowSnrs[i] >= 7.0) {
      if (winStart === null) winStart = Math.max(0, bestTimes[i] - 2);
    } else if (winStart !== null) {
      const endSec = bestTimes[i - 1] + 2;
      if (endSec - winStart >= 3) {
        activeLeakWindows.push({
          startSec: Number(winStart.toFixed(1)),
          endSec: Number(endSec.toFixed(1)),
          reason: `${bestCand.harmonic} Hz indoor AC power-grid hum lock (${bestCand.family} Hz grid)`,
        });
      }
      winStart = null;
    }
  }
  if (winStart !== null && bestTimes.length > 0) {
    activeLeakWindows.push({
      startSec: Number(winStart.toFixed(1)),
      endSec: Number((bestTimes[bestTimes.length - 1] + 2).toFixed(1)),
      reason: `${bestCand.harmonic} Hz indoor AC power-grid hum lock (${bestCand.family} Hz grid)`,
    });
  }

  return {
    reliable,
    gridFamilyHz: reliable ? bestCand.family : null,
    harmonicUsedHz: bestCand.harmonic,
    snrDbMedian: Number(bestMedianSnr.toFixed(2)),
    timesSec: bestTimes,
    freqsHz50Scale: bestFreqsNormalized,
    splices,
    activeLeakWindows,
  };
}

function parseWavPcm(bytes: Uint8Array): { sampleRate: number; samples: Float32Array } | null {
  if (bytes.length < 44) return null;
  const magic = decodeLatin1(bytes, 4);
  const wave = decodeLatin1(bytes.subarray(8, 12));
  if (magic !== "RIFF" || wave !== "WAVE") return null;

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 8000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLen = 0;

  while (offset + 8 <= bytes.length) {
    const chunkId = decodeLatin1(bytes.subarray(offset, offset + 4));
    const chunkSize = dv.getUint32(offset + 4, true);
    if (chunkId === "fmt " && offset + 24 <= bytes.length) {
      audioFormat = dv.getUint16(offset + 8, true);
      numChannels = Math.max(1, dv.getUint16(offset + 10, true));
      sampleRate = dv.getUint32(offset + 12, true);
      bitsPerSample = dv.getUint16(offset + 22, true);
    } else if (chunkId === "data") {
      dataStart = offset + 8;
      dataLen = Math.min(chunkSize, bytes.length - dataStart);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || dataLen <= 0) return null;
  const bytesPerSample = Math.max(1, bitsPerSample >> 3);
  const frameStride = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataLen / frameStride);
  // Anti-aliased boxcar low-pass decimation to ~1000 Hz preserves 50–150 Hz ENF without folding speech noise
  const decim = sampleRate > 2000 ? Math.max(1, Math.floor(sampleRate / 1000)) : 1;
  const outLen = Math.floor(totalFrames / decim);
  const out = new Float32Array(outLen);

  for (let i = 0; i < outLen; i++) {
    let acc = 0;
    for (let d = 0; d < decim; d++) {
      const pos = dataStart + (i * decim + d) * frameStride;
      if (audioFormat === 3 && bitsPerSample === 32 && pos + 4 <= bytes.length) {
        acc += dv.getFloat32(pos, true);
      } else if (bitsPerSample === 16 && pos + 2 <= bytes.length) {
        acc += dv.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 8 && pos < bytes.length) {
        acc += (bytes[pos] - 128) / 128;
      }
    }
    out[i] = acc / decim;
  }

  return { sampleRate: sampleRate / decim, samples: out };
}

export async function scanArtifactBatch(
  inputs: RawArtifactInput[],
  existingBankLedger: Map<string, BankLedgerEntry> = new Map(),
  options: { onProgress?: (message: string) => void } = {}
): Promise<BatchScanResult> {
  const reportProgress = (msg: string) => options.onProgress?.(msg);
  const files: EvidenceFile[] = [];
  const events: TimelineEvent[] = [];
  const findings: Finding[] = [];
  const enfTracesByFileId: Record<string, PcmEnfAnalysis> = {};
  const videoReportsByFileId: Record<string, VideoContainerReport> = {};
  const expandedBytesByFileId: Record<string, Uint8Array> = {};
  const bankLedger = new Map<string, BankLedgerEntry>(existingBankLedger);

  // Expand any .zip evidence bundle locally in memory (bomb-capped inside readZipEntries)
  const expandedInputs: Array<RawArtifactInput & { parentZip?: { fileId: string; name: string; sha256: string } }> = [];
  for (const input of inputs) {
    const safeName = input.name.split(/[/\\]/).pop() ?? input.name;
    if (safeName.toLowerCase().endsWith(".zip")) {
      reportProgress(`Unpacking ${safeName}...`);
      const sha = await sha256Bytes(input.bytes);
      const zipFileId = `UPL-${sha.slice(0, 8).toUpperCase()}`;
      const zipMembers = await readZipEntries(input.bytes);
      files.push({
        file_id: zipFileId,
        original_name: safeName,
        vault_copy_path: input.objectUrl ?? `/case_data/${encodeURIComponent(safeName)}`,
        sha256_hash: sha,
        source_type: "ARCHIVE_ZIP",
      });
      findings.push({
        finding_id: `FND-ZIP-${zipFileId}`,
        category: "BENIGN_REENCODE_WARNING",
        is_alert: false,
        confidence: "INCONCLUSIVE",
        uncertainty_reason: "Evidence bundle unpacked locally in memory; inspect each extracted member below.",
        summary: `Unpacked ${zipMembers.length} file(s) from ${safeName} locally.`,
        evidence_pointers: [
          {
            file_id: zipFileId,
            original_name: safeName,
            sha256: sha,
            locator: `zip:${zipMembers.length}_files`,
            raw_excerpt: zipMembers.map((z) => z.name).slice(0, 12).join(", "),
          },
        ],
        metadata: { member_count: zipMembers.length, parent_zip_sha256: sha },
      });
      for (const m of zipMembers) {
        if (!m.name.toLowerCase().endsWith(".zip")) {
          expandedInputs.push({
            name: m.name,
            bytes: m.bytes,
            parentZip: { fileId: zipFileId, name: safeName, sha256: sha },
          });
        }
      }
    } else {
      expandedInputs.push(input);
    }
  }

  const prepared: Array<{
    input: RawArtifactInput;
    ef: EvidenceFile;
    parentZip?: { fileId: string; name: string; sha256: string };
  }> = [];

  for (const input of expandedInputs) {
    const safeName = input.name.split(/[/\\]/).pop() ?? input.name;
    reportProgress(`Classifying ${safeName}...`);
    const sourceType = classifyArtifact(safeName, input.bytes);
    if (!sourceType) continue;
    const sha = await sha256Bytes(input.bytes);
    const fileId = `UPL-${sha.slice(0, 8).toUpperCase()}`;
    if (input.parentZip) {
      expandedBytesByFileId[fileId] = input.bytes;
    }
    const ef: EvidenceFile = {
      file_id: fileId,
      original_name: safeName,
      vault_copy_path: input.parentZip
        ? `/api/files/${encodeURIComponent(fileId)}/raw`
        : (input.objectUrl ?? `/case_data/${encodeURIComponent(safeName)}`),
      sha256_hash: sha,
      source_type: sourceType,
    };
    files.push(ef);
    prepared.push({ input, ef, parentZip: input.parentZip });
  }

  // Pre-parse all sheets for every tabular file (CSV, TSV, XLSX, XLS, ODS) so multi-sheet workbooks run full forensics
  const sheetsByFileId = new Map<string, ParsedSheet[]>();
  const isTabularFile = (ef: EvidenceFile) =>
    isDelimitedTextFile(ef.original_name) ||
    isExcelFile(ef.original_name) ||
    ef.source_type === "BANK_CSV" ||
    ef.source_type === "CDR_CSV" ||
    ef.source_type === "GRID_LOG" ||
    ef.source_type === "IPDR_CSV" ||
    ef.source_type === "SDR_CSV" ||
    ef.source_type === "TOWER_DUMP_CSV" ||
    ef.source_type === "NCRP_CSV";

  function getCol(row: Record<string, string>, keys: string[]): string {
    for (const k of keys) {
      const v = row[k] ?? row[k.toLowerCase()];
      if (v !== undefined && String(v).trim() !== "") return String(v).trim();
    }
    return "";
  }

  function formatMaybeExcelDate(val: string): string {
    const s = val.trim();
    if (!s) return "";
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const serial = Number(s);
      if (Number.isFinite(serial) && serial > 20000 && serial < 70000) {
        const ms = Math.round((serial - 25569) * 86400 * 1000);
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) {
          const dd = String(d.getUTCDate()).padStart(2, "0");
          const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
          const yy = d.getUTCFullYear();
          const hh = String(d.getUTCHours()).padStart(2, "0");
          const mi = String(d.getUTCMinutes()).padStart(2, "0");
          return `${dd}/${mm}/${yy} ${hh}:${mi}`;
        }
      }
    }
    return s;
  }

  function extractCdrWorkbookIntelligence(sheets: ParsedSheet[]) {
    const byLower = new Map<string, ParsedSheet>();
    for (const s of sheets) byLower.set(s.sheetName.toLowerCase(), s);

    const hasDuplicateRawAndCorrected =
      byLower.has("originalsheet") && byLower.has("corrected");

    let target_number = "";

    // 1. IMEI & SIM switch timeline (MaxIMEI + DailyIMEIATracking)
    const imeiById = new Map<
      string,
      {
        imei: string;
        imsi: string;
        handset: string;
        from: string;
        to: string;
        calls: number;
        duration: string;
        first_tower: string;
      }
    >();
    const maxImeiSheet = byLower.get("maximei");
    if (maxImeiSheet) {
      for (const r of maxImeiSheet.rows) {
        const imei = getCol(r, ["imeia", "imei"]);
        if (!imei) continue;
        imeiById.set(imei, {
          imei,
          imsi: "",
          handset: getCol(r, ["handsetdetail", "handset"]),
          from: formatMaybeExcelDate(getCol(r, ["firstcall", "fromcalldate"])),
          to: formatMaybeExcelDate(getCol(r, ["lastcall", "tocalldate"])),
          calls: Number(getCol(r, ["calls", "totalcalls"]).replace(/[^0-9]/g, "")) || 0,
          duration: "",
          first_tower: "",
        });
      }
    }
    const dailyImeiSheet = byLower.get("dailyimeiatracking");
    if (dailyImeiSheet) {
      for (const r of dailyImeiSheet.rows) {
        const mob = getCol(r, ["mobile", "msisdn"]);
        if (mob && !target_number) target_number = mob;
        const imei = getCol(r, ["imeia", "imei"]);
        if (!imei) continue;
        const prev = imeiById.get(imei) ?? {
          imei,
          imsi: "",
          handset: "",
          from: "",
          to: "",
          calls: 0,
          duration: "",
          first_tower: "",
        };
        imeiById.set(imei, {
          imei,
          imsi: getCol(r, ["imsia", "imsi"]) || prev.imsi,
          handset: getCol(r, ["handsetdetail", "handset"]) || prev.handset,
          from: formatMaybeExcelDate(getCol(r, ["fromcalldate", "firstcall"])) || prev.from,
          to: formatMaybeExcelDate(getCol(r, ["tocalldate", "lastcall"])) || prev.to,
          calls: Number(getCol(r, ["totalcalls", "calls"]).replace(/[^0-9]/g, "")) || prev.calls,
          duration: getCol(r, ["totalcallduration", "duration"]) || prev.duration,
          first_tower: getCol(r, ["firstcellidaaddress", "address"]) || prev.first_tower,
        });
      }
    }
    const imei_timeline = Array.from(imeiById.values())
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 10);

    // 2. Top contacts merged from MaxCall + MaxDuration
    const durationByNum = new Map<string, string>();
    const maxDurSheet = byLower.get("maxduration");
    if (maxDurSheet) {
      for (const r of maxDurSheet.rows) {
        const num = getCol(r, ["number", "bparty"]);
        const dur = getCol(r, ["totalduration", "duration"]);
        if (num && dur) durationByNum.set(num, dur);
      }
    }
    const top_contacts: Array<{
      number: string;
      name: string;
      circle: string;
      calls: number;
      duration: string;
      is_target: boolean;
    }> = [];
    const maxCallSheet = byLower.get("maxcall");
    if (maxCallSheet) {
      for (const r of maxCallSheet.rows.slice(0, 25)) {
        const num = getCol(r, ["number", "bparty"]);
        if (!num) continue;
        const foundIn = getCol(r, ["foundin"]).toUpperCase();
        const isTarget = foundIn === "A" || (Boolean(target_number) && num === target_number);
        if (isTarget && !target_number) target_number = num;
        top_contacts.push({
          number: num,
          name: getCol(r, ["address", "name"]).replace(/^-Truecaller:\s*/i, "").trim().slice(0, 60),
          circle: getCol(r, ["circle", "operator"]),
          calls: Number(getCol(r, ["calls", "total"]).replace(/[^0-9]/g, "")) || 0,
          duration: durationByNum.get(num) ?? "",
          is_target: isTarget,
        });
      }
    }

    // 3. State / Circle breakdown (MaxCircleCall)
    const circles: Array<{
      circle: string;
      total: number;
      call_in: number;
      call_out: number;
    }> = [];
    const circleSheet = byLower.get("maxcirclecall");
    if (circleSheet) {
      for (const r of circleSheet.rows.slice(0, 12)) {
        const circle = getCol(r, ["circle", "state"]);
        if (!circle) continue;
        circles.push({
          circle,
          total: Number(getCol(r, ["total", "calls"]).replace(/[^0-9]/g, "")) || 0,
          call_in: Number(getCol(r, ["call-in", "callin"]).replace(/[^0-9]/g, "")) || 0,
          call_out: Number(getCol(r, ["call-out", "callout"]).replace(/[^0-9]/g, "")) || 0,
        });
      }
    }

    // 4. Top cell towers & GPS (MaxLocation)
    const top_locations: Array<{
      cell_id: string;
      calls: number;
      address: string;
      lat: string;
      lon: string;
    }> = [];
    const locSheet = byLower.get("maxlocation");
    if (locSheet) {
      for (const r of locSheet.rows.slice(0, 12)) {
        const cell_id = getCol(r, ["firstcellida", "cellid", "cgi"]);
        if (!cell_id) continue;
        top_locations.push({
          cell_id,
          calls: Number(getCol(r, ["calls", "total"]).replace(/[^0-9]/g, "")) || 0,
          address: getCol(r, ["firstcellidaaddress", "address"]),
          lat: getCol(r, ["latitude", "lat"]),
          lon: getCol(r, ["langitude", "longitude", "lon", "lng"]),
        });
      }
    }

    if (
      imei_timeline.length === 0 &&
      top_contacts.length === 0 &&
      circles.length === 0 &&
      top_locations.length === 0
    ) {
      return null;
    }
    return {
      has_duplicate_raw_and_corrected: hasDuplicateRawAndCorrected,
      target_number,
      imei_timeline,
      top_contacts,
      circles,
      top_locations,
    };
  }

  for (const { input, ef } of prepared) {
    if (!isTabularFile(ef)) continue;
    const sheets = parseAllSpreadsheetSheets(ef.original_name, input.bytes);
    sheetsByFileId.set(ef.file_id, sheets);

    if (isExcelFile(ef.original_name) && sheets.length > 0) {
      const sheetSummary = sheets
        .map((s) => `${s.sheetName} (${s.rows.length} rows → ${s.role})`)
        .join(" · ");
      const cdrIntelligence = extractCdrWorkbookIntelligence(sheets);
      findings.push({
        finding_id: `FND-WB-SHEETS-${ef.file_id}`,
        category: "BENIGN_REENCODE_WARNING",
        is_alert: false,
        confidence: "MEDIUM",
        uncertainty_reason:
          "All non-empty sheets inside this Excel workbook were auto-detected, classified, and analyzed together inside the Case Evidence Vault.",
        summary: `Workbook ${ef.original_name}: Detected ${sheets.length} sheet(s) — ${sheetSummary}.`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: `workbook:${sheets.length}_sheets`,
            raw_excerpt: sheetSummary.slice(0, 260),
          },
        ],
        metadata: {
          sheet_count: sheets.length,
          sheets: sheets.map((s) => ({
            name: s.sheetName,
            role: s.role,
            rows: s.rows.length,
            headers: s.headers.slice(0, 10),
          })),
          ...(cdrIntelligence ? { cdr_intelligence: cdrIntelligence } : {}),
        },
      });
    }
  }

  // Helper to format locator cleanly for multi-sheet Excel vs plain CSV
  const sheetLoc = (fileName: string, sheetName: string, rowNum: number) =>
    isExcelFile(fileName) ? `sheet:${sheetName}!row:${rowNum}` : `row:${rowNum}`;

  // Track cross-file linking indices populated during Pass 1 & Pass 2
  const imeiToFiles = new Map<string, Array<{ fileId: string; fileName: string; sha256: string; locator: string; target: string; excerpt: string }>>();
  const towerHits: Array<{ tower: string; target: string; ms: number; assumedIst: boolean; fileId: string; fileName: string; sha256: string; locator: string; excerpt: string }> = [];
  // Uncapped lightweight correlation indexes so Pass 3 & Pass 4 cover 100% of rows even on >2,000-row sheets
  const fullPhoneIndex = new Map<string, Map<string, { ef: EvidenceFile; locator: string; excerpt: string }>>();
  const indexPhoneForCorrelation = (rawActor: string | null | undefined, ef: EvidenceFile, locator: string, excerpt: string) => {
    const norm = normalizePhone(rawActor);
    if (!norm) return;
    const fm = fullPhoneIndex.get(norm) ?? new Map<string, { ef: EvidenceFile; locator: string; excerpt: string }>();
    if (!fm.has(ef.file_id)) fm.set(ef.file_id, { ef, locator, excerpt });
    fullPhoneIndex.set(norm, fm);
  };
  const allCdrDated: Array<{ fileId: string; locator: string; excerpt: string; actorFrom: string; actorTo: string; ms: number; assumedIst: boolean }> = [];
  const allBankDated: Array<{ eventId: string; fileId: string; locator: string; excerpt: string; amountInr: number; utrRef: string | null; ms: number; assumedIst: boolean }> = [];

  // Pass 1: Index ALL BANK_CSV sheets across all files so cross-sheet & cross-file UTR checks work regardless of drop order
  for (const { ef } of prepared) {
    const sheets = sheetsByFileId.get(ef.file_id) ?? [];
    for (const sheet of sheets) {
      if (sheet.role !== "BANK_CSV") continue;
      reportProgress(`Scanning bank sheet ${sheet.sheetName} (${sheet.rows.length.toLocaleString("en-IN")} rows)...`);
      let bankParsedCount = 0;
      let bankEmittedEvents = 0;
      let bankTotalInr = 0;
      let bankUtrCount = 0;
      let maxTxn = 0;
      let maxTxnLabel = "";
      sheet.rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const tsRaw = pickField(row, [/timestamp_utc/, /timestamp/, /txn.?date/, /value.?date/, /\bdate\b/]);
        const ts = maybeDecodeExcelSerialDate(tsRaw);
        const amtRaw = pickField(row, [/amount_inr/, /\bamount\b/, /withdrawal/, /debit/, /deposit/, /credit/]);
        const amt = Number(amtRaw.replace(/[₹,INR\s]/gi, ""));
        if (!Number.isFinite(amt) || amtRaw === "" || amt === 0) return;
        const rowText = Object.values(row).join(" ");
        const refField = pickField(row, [/utr_ref/, /\butr\b/, /upi.?ref/, /\brrn\b/, /chq.?ref/, /ref(erence)?/, /txn.?id/]);
        const utr = (
          refField ||
          extractUtr(rowText) ||
          extractNumericRrn(`${refField} ${rowText}`) ||
          ""
        ).toUpperCase();
        const drCr = pickField(row, [/dr.?cr/, /txn_type/, /\btype\b/]);
        const txnType = drCr || "TXN";
        const cparty = pickField(row, [/counterparty/, /payee/, /bene(ficiary)?/, /narration/, /particular/, /description/]) || "UNKNOWN";
        const loc = sheetLoc(ef.original_name, sheet.sheetName, rowNum);
        const excerpt = `${ts} | ${utr || "NO_UTR"} | ${txnType} | INR ${amt.toFixed(2)} | ${cparty}`;
        const parsedTs = parseIndianTimestampToUtc(ts);

        bankParsedCount += 1;
        bankTotalInr += Math.abs(amt);
        if (utr) bankUtrCount += 1;
        if (Math.abs(amt) > maxTxn) {
          maxTxn = Math.abs(amt);
          maxTxnLabel = `${utr || cparty} (INR ${Math.abs(amt).toLocaleString("en-IN")})`;
        }

        if (parsedTs.isoUtc && Math.abs(amt) >= 1_000 && allBankDated.length < 25000) {
          const ms = Date.parse(parsedTs.isoUtc);
          if (Number.isFinite(ms)) {
            allBankDated.push({
              eventId: `EV-BANK-${ef.file_id}-${sheet.sheetName.replace(/\W+/g, "_")}-${rowNum}`,
              fileId: ef.file_id,
              locator: loc,
              excerpt,
              amountInr: amt,
              utrRef: utr || null,
              ms,
              assumedIst: parsedTs.assumedIst,
            });
          }
        }
        indexPhoneForCorrelation(cparty, ef, loc, excerpt);

        if (bankEmittedEvents < MAX_EVENTS_PER_LARGE_SHEET) {
          bankEmittedEvents += 1;
          events.push({
            event_id: `EV-BANK-${ef.file_id}-${sheet.sheetName.replace(/\W+/g, "_")}-${rowNum}`,
            file_id: ef.file_id,
            source_type: "BANK_CSV",
            source_locator: loc,
            raw_excerpt: excerpt,
            ts_raw: ts || loc,
            ts_utc: parsedTs.isoUtc,
            tz_confidence: parsedTs.isoUtc ? (parsedTs.assumedIst ? "IST_ASSUMED" : "EXACT") : "AMBIGUOUS",
            actor_to: cparty,
            amount_inr: amt,
            utr_ref: utr || null,
            event_type: `BANK_${txnType}`,
          });
        }

        if (utr) {
          bankLedger.set(utr, {
            utr,
            amountInr: amt,
            fileId: ef.file_id,
            fileName: ef.original_name,
            sha256: ef.sha256_hash,
            locator: loc,
            rawExcerpt: excerpt,
          });
        }
      });

      if (bankParsedCount > 0 && (isExcelFile(ef.original_name) || bankParsedCount > MAX_EVENTS_PER_LARGE_SHEET)) {
        const capNote = bankParsedCount > MAX_EVENTS_PER_LARGE_SHEET ? ` (timeline shows first ${bankEmittedEvents} events; totals cover all rows)` : "";
        findings.push({
          finding_id: `FND-BANK-SUM-${ef.file_id}-${sheet.sheetName.replace(/\W+/g, "_")}`,
          category: "MONEY_TRAIL_HOLD",
          is_alert: false,
          confidence: "MEDIUM",
          uncertainty_reason: "Bank sheet parsed across the full workbook; pair with chats or receipt PDFs to detect UTR contradictions.",
          summary: `${ef.original_name} [${sheet.sheetName}]: Parsed ${bankParsedCount} transaction row(s) (${bankUtrCount} with UTR/RRN, total ₹${Math.round(bankTotalInr).toLocaleString("en-IN")}${maxTxnLabel ? `, largest: ${maxTxnLabel}` : ""})${capNote}.`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: `sheet:${sheet.sheetName}!1-${bankParsedCount}`,
              raw_excerpt: `Rows=${bankParsedCount}, UTRs=${bankUtrCount}, TotalVolume=INR ${Math.round(bankTotalInr)}, Largest=${maxTxnLabel || "n/a"}`,
            },
          ],
          metadata: {
            sheet_name: sheet.sheetName,
            row_count: bankParsedCount,
            emitted_events: bankEmittedEvents,
            utr_count: bankUtrCount,
            total_inr: bankTotalInr,
          },
        });
      }
    }
  }

  // Index first GRID_LOG sheet across all files so audio ENF traces can recover timestamps live
  let gridLog: { freqs: number[]; timestamps: string[] } | null = null;
  for (const { ef } of prepared) {
    if (gridLog) break;
    const sheets = sheetsByFileId.get(ef.file_id) ?? [];
    for (const sheet of sheets) {
      if (sheet.role !== "GRID_LOG") continue;
      const freqs: number[] = [];
      const timestamps: string[] = [];
      for (const row of sheet.rows) {
        const f = Number(pickField(row, [/grid_freq_hz/, /freq_hz/, /frequency/]));
        const ts = pickField(row, [/timestamp_ist/, /timestamp_utc/, /timestamp/, /ts_utc/]);
        if (Number.isFinite(f) && f > 40 && f < 70 && ts) {
          freqs.push(f);
          timestamps.push(ts);
        }
      }
      if (freqs.length >= 15) {
        gridLog = { freqs, timestamps };
        break;
      }
    }
  }

  const CDR_SUMMARY_SHEET_NAMES = new Set([
    "maxcall",
    "maxcirclecall",
    "maxduration",
    "maximei",
    "dailyimeiatracking",
    "maxlocation",
  ]);

  // Pass 2: Process ALL remaining sheets (CDR, Chat/SMS, Generic) + non-tabular files
  for (const { input, ef } of prepared) {
    if (isTabularFile(ef)) {
      const sheets = sheetsByFileId.get(ef.file_id) ?? [];
      for (const sheet of sheets) {
        const safeSheet = sheet.sheetName.replace(/\W+/g, "_");
        if (sheet.role === "CDR_CSV" && CDR_SUMMARY_SHEET_NAMES.has(sheet.sheetName.toLowerCase())) {
          findings.push({
            finding_id: `FND-SHEET-SUM-${ef.file_id}-${safeSheet}`,
            category: "BENIGN_REENCODE_WARNING",
            is_alert: false,
            confidence: "INCONCLUSIVE",
            uncertainty_reason:
              "Pre-aggregated operator CDR summary sheet extracted into Police CDR Deep Intelligence.",
            summary: `Summary sheet "${sheet.sheetName}" (${ef.original_name}): ${sheet.rows.length} row(s) extracted into Police CDR Deep Intelligence panel.`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: `sheet:${sheet.sheetName}`,
                raw_excerpt: `Headers=[${sheet.headers.slice(0, 8).join(", ")}] | Rows=${sheet.rows.length}`,
              },
            ],
            metadata: { sheet_name: sheet.sheetName, row_count: sheet.rows.length, role: "CDR_SUMMARY" },
          });
          continue;
        }
        if (sheet.role === "IPDR_CSV" || sheet.role === "SDR_CSV" || sheet.role === "TOWER_DUMP_CSV" || sheet.role === "NCRP_CSV") {
          const uniqueTargets = new Set<string>();
          const uniqueIps = new Set<string>();
          const uniqueTowers = new Set<string>();
          let parsedCount = 0;
          let totalAmount = 0;
          let emitted = 0;
          sheet.rows.forEach((row, idx) => {
            const rowNum = idx + 2;
            const nonEmpty = Object.values(row).filter((v) => v && v.trim()).length;
            if (nonEmpty < 2) return;
            parsedCount += 1;
            const target = pickField(row, [/target/, /msisdn/, /calling/, /subscriber/, /mobile/, /phone/, /a[ _-]?party/]);
            const ip = pickField(row, [/src[ _-]?ip/, /source[ _-]?ip/, /nat[ _-]?ip/, /public[ _-]?ip/]);
            const tower = pickField(row, [/cell.?id/, /ecgi/, /\bcgi\b/, /tower/, /\blac\b/]);
            const amtRaw = pickField(row, [/disputed/, /lien/, /amount/]);
            const amtNum = Number(amtRaw.replace(/[₹,INR\s]/gi, ""));
            if (Number.isFinite(amtNum) && amtNum > 0) totalAmount += amtNum;
            if (target) uniqueTargets.add(target);
            if (ip) uniqueIps.add(ip);
            if (tower) uniqueTowers.add(tower);
            const tsRaw = maybeDecodeExcelSerialDate(pickField(row, [/timestamp/, /start.?time/, /activation.?date/, /\bdate\b/]));
            const parsedTs = parseIndianTimestampToUtc(tsRaw);
            const loc = sheetLoc(ef.original_name, sheet.sheetName, rowNum);
            if (emitted < MAX_EVENTS_PER_LARGE_SHEET) {
              emitted += 1;
              events.push({
                event_id: `EV-${sheet.role}-${ef.file_id}-${safeSheet}-${rowNum}`,
                file_id: ef.file_id,
                source_type: sheet.role,
                source_locator: loc,
                raw_excerpt: Object.entries(row).filter(([, v]) => v).slice(0, 6).map(([k, v]) => `${k}=${v}`).join(" | "),
                ts_raw: tsRaw || loc,
                ts_utc: parsedTs.isoUtc,
                tz_confidence: parsedTs.isoUtc ? (parsedTs.assumedIst ? "IST_ASSUMED" : "EXACT") : "AMBIGUOUS",
                actor_from: target || ip || null,
                actor_to: pickField(row, [/dst[ _-]?ip/, /bene(ficiary)?/, /account/]) || null,
                amount_inr: Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null,
                event_type: sheet.role,
              });
            }
          });
          const labelMap: Record<string, string> = {
            IPDR_CSV: `IPDR log (${uniqueIps.size} unique source/NAT IPs)`,
            SDR_CSV: `SDR/CAF subscriber sheet (${uniqueTargets.size} subscriber(s))`,
            TOWER_DUMP_CSV: `Tower dump (${uniqueTargets.size} unique numbers across ${uniqueTowers.size} cell ID(s))`,
            NCRP_CSV: `NCRP 1930 ledger (₹${Math.round(totalAmount).toLocaleString("en-IN")} total disputed/lien)`,
          };
          findings.push({
            finding_id: `FND-${sheet.role}-${ef.file_id}-${safeSheet}`,
            category: sheet.role === "NCRP_CSV" ? "MONEY_TRAIL_HOLD" : "BENIGN_REENCODE_WARNING",
            is_alert: false,
            confidence: "MEDIUM",
            uncertainty_reason: `Parsed ${sheet.role} sheet locally; pair with CDR/Bank/Chat files for cross-file linking.`,
            summary: `${ef.original_name} [${sheet.sheetName}]: ${labelMap[sheet.role]} — ${parsedCount} row(s).`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: `sheet:${sheet.sheetName}!1-${parsedCount}`,
                raw_excerpt: `Role=${sheet.role}, Rows=${parsedCount}, Headers=[${sheet.headers.slice(0, 8).join(", ")}]`,
              },
            ],
            metadata: {
              sheet_name: sheet.sheetName,
              role: sheet.role,
              row_count: parsedCount,
              unique_targets: uniqueTargets.size,
              unique_ips: uniqueIps.size,
              unique_towers: uniqueTowers.size,
              total_amount_inr: totalAmount,
            },
          });
          continue;
        }
        if (sheet.role === "CDR_CSV") {
          reportProgress(`Scanning CDR sheet ${sheet.sheetName} (${sheet.rows.length.toLocaleString("en-IN")} rows)...`);
          const missingTzRows: Array<{ rowNum: number; tsRaw: string; excerpt: string; loc: string }> = [];
          const contactCounts = new Map<string, number>();
          const imeiSet = new Set<string>();
          const imsiSet = new Set<string>();
          const towerSet = new Set<string>();
          let totalCalls = 0;
          let emittedCdrEvents = 0;
          let totalDurSec = 0;
          let firstDate = "";
          let lastDate = "";

          sheet.rows.forEach((row, idx) => {
            const rowNum = idx + 2;
            const tsOnly = pickField(row, [/call.?timestamp/, /timestamp/, /start.?time/]);
            const datePart = pickField(row, [/call.?date/, /\bdate\b/]);
            const timePart = pickField(row, [/call.?time/, /\btime\b/]);
            const tsRawRaw = tsOnly || [datePart, timePart].filter(Boolean).join(" ").trim();
            const tsRaw = maybeDecodeExcelSerialDate(tsRawRaw);
            const tz = pickField(row, [/timezone/, /\btz\b/]);
            const calling = pickField(row, [/calling.?party/, /calling.?number/, /calling/, /a[ _-]?party/, /target.?no/, /source.?num/, /msisdn/]);
            const called = pickField(row, [/called.?party/, /called.?number/, /called/, /b[ _-]?party/, /dest.?num/, /other.?party/]);
            const durStr = pickField(row, [/duration.?sec/, /call.?duration/, /duration/, /\bdurs?\b/, /\bdurn\b/]);
            const imei = pickField(row, [/\bimei\b/]);
            const imsi = pickField(row, [/\bimsi\b/]);
            const tower = pickField(row, [/first.?cell/, /cell.?id/, /ecgi/, /last.?cell/, /tower/, /\bcgi\b/, /location/]);

            const nonEmptyCount = Object.values(row).filter((v) => v && v.trim()).length;
            if (nonEmptyCount < 2) return;
            if (!tsRaw && !calling && !called) return;

            totalCalls += 1;
            const durNum = Number(durStr.replace(/[^0-9.]/g, ""));
            if (Number.isFinite(durNum) && durNum > 0) totalDurSec += durNum;
            if (tsRaw) {
              if (!firstDate) firstDate = tsRaw;
              lastDate = tsRaw;
            }
            const parsedTs = parseIndianTimestampToUtc(tsRaw, tz);
            if (imei && /\d{10,}/.test(imei)) {
              imeiSet.add(imei);
              if ((imeiToFiles.get(imei)?.length ?? 0) < 8) {
                const list = imeiToFiles.get(imei) ?? [];
                if (!list.some((x) => x.fileId === ef.file_id && x.target === calling)) {
                  list.push({
                    fileId: ef.file_id,
                    fileName: ef.original_name,
                    sha256: ef.sha256_hash,
                    locator: sheetLoc(ef.original_name, sheet.sheetName, rowNum),
                    target: calling || "?",
                    excerpt: `${tsRaw || "?"} | ${calling || "?"} -> ${called || "?"} | IMEI:${imei}`,
                  });
                  imeiToFiles.set(imei, list);
                }
              }
            }
            if (imsi && /\d{10,}/.test(imsi)) imsiSet.add(imsi);
            if (tower) {
              towerSet.add(tower);
              if (parsedTs.isoUtc && calling && towerHits.length < 15000) {
                const ms = Date.parse(parsedTs.isoUtc);
                if (Number.isFinite(ms)) {
                  towerHits.push({
                    tower,
                    target: normalizePhone(calling) ?? calling,
                    ms,
                    assumedIst: parsedTs.assumedIst,
                    fileId: ef.file_id,
                    fileName: ef.original_name,
                    sha256: ef.sha256_hash,
                    locator: sheetLoc(ef.original_name, sheet.sheetName, rowNum),
                    excerpt: `${tsRaw} | ${calling} | Cell:${tower}`,
                  });
                }
              }
            }

            const peer = called || calling;
            if (peer && peer !== "?") {
              contactCounts.set(peer, (contactCounts.get(peer) ?? 0) + 1);
            }

            const loc = sheetLoc(ef.original_name, sheet.sheetName, rowNum);
            const excerpt = `${tsRaw || loc} (tz='${tz || "IST_ASSUMED"}') | ${calling || "?"} -> ${called || "?"} | ${durStr || "0"}s${imei ? ` | IMEI:${imei}` : ""}${tower ? ` | Cell:${tower}` : ""}`;
            indexPhoneForCorrelation(calling, ef, loc, excerpt);
            indexPhoneForCorrelation(called, ef, loc, excerpt);
            if (parsedTs.isoUtc && allCdrDated.length < 25000) {
              const ms = Date.parse(parsedTs.isoUtc);
              if (Number.isFinite(ms)) {
                allCdrDated.push({
                  fileId: ef.file_id,
                  locator: loc,
                  excerpt,
                  actorFrom: calling || "?",
                  actorTo: called || "?",
                  ms,
                  assumedIst: parsedTs.assumedIst,
                });
              }
            }
            if (emittedCdrEvents < MAX_EVENTS_PER_LARGE_SHEET) {
              emittedCdrEvents += 1;
              events.push({
                event_id: `EV-CDR-${ef.file_id}-${safeSheet}-${rowNum}`,
                file_id: ef.file_id,
                source_type: "CDR_CSV",
                source_locator: loc,
                raw_excerpt: excerpt,
                ts_raw: tsRaw || loc,
                ts_utc: parsedTs.isoUtc,
                tz_confidence: parsedTs.isoUtc ? (parsedTs.assumedIst ? "IST_ASSUMED" : "EXACT") : "AMBIGUOUS",
                actor_from: calling || null,
                actor_to: called || null,
                event_type: pickField(row, [/call.?type/, /service.?type/]) || "VOICE",
              });
            }

            if (!tz && tsRaw) {
              missingTzRows.push({ rowNum, tsRaw, excerpt, loc });
            }
          });

          const topContacts = [...contactCounts.entries()].sort((a, b) => b[1] - a[1]);
          const topPeer = topContacts[0];
          const detectedHeaders = sheet.headers.slice(0, 8).join(", ");

          if (missingTzRows.length === 1) {
            const m0 = missingTzRows[0];
            findings.push({
              finding_id: `FND-TZ-${ef.file_id}-${safeSheet}-${m0.rowNum}`,
              category: "AMBIGUOUS_TZ",
              is_alert: true,
              confidence: "UNCERTAIN",
              uncertainty_reason: "CDR row lacks timezone offset; confirm UTC vs IST with telecom operator header.",
              summary: `Call record row ${m0.rowNum} (${m0.tsRaw}) in ${ef.original_name} [${sheet.sheetName}] is missing timezone metadata.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: m0.loc,
                  raw_excerpt: m0.excerpt,
                },
              ],
              metadata: { ts_raw: m0.tsRaw, sheet_name: sheet.sheetName },
            });
          } else if (missingTzRows.length > 1) {
            const sample = missingTzRows[0];
            findings.push({
              finding_id: `FND-TZ-BULK-${ef.file_id}-${safeSheet}`,
              category: "AMBIGUOUS_TZ",
              is_alert: true,
              confidence: "UNCERTAIN",
              uncertainty_reason: "Indian telecom CDR sheets often omit explicit UTC/IST offsets; confirm IST with TSP before timeline alignment.",
              summary: `${ef.original_name} [${sheet.sheetName}]: ${missingTzRows.length} call record rows lack explicit timezone metadata (e.g., ${sample.tsRaw}).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}!${missingTzRows.length}_missing_tz`,
                  raw_excerpt: sample.excerpt,
                },
              ],
              metadata: { missing_tz_rows: missingTzRows.length, first_ts: sample.tsRaw, sheet_name: sheet.sheetName },
            });
          }

          if (imeiSet.size >= 2) {
            const imeiList = [...imeiSet].slice(0, 6).join(", ");
            findings.push({
              finding_id: `FND-CDR-IMEI-${ef.file_id}-${safeSheet}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "MEDIUM",
              uncertainty_reason: "Multiple IMEIs on one number can indicate handset swap, dual-device use, or cloned SIM investigation lead.",
              summary: `Multiple devices detected in ${ef.original_name} [${sheet.sheetName}]: ${imeiSet.size} unique IMEIs observed (${imeiList}).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}!imei_summary`,
                  raw_excerpt: `UniqueIMEIs=${imeiSet.size} [${imeiList}] across ${totalCalls} calls`,
                },
              ],
              metadata: { sheet_name: sheet.sheetName, unique_imei_count: imeiSet.size, imeis: [...imeiSet].slice(0, 10) },
            });
          }

          if (imsiSet.size >= 2) {
            const imsiList = [...imsiSet].slice(0, 6).join(", ");
            findings.push({
              finding_id: `FND-CDR-IMSI-${ef.file_id}-${safeSheet}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "MEDIUM",
              uncertainty_reason: "Multiple IMSIs indicate SIM replacement or multiple subscriber profiles in the CDR sheet.",
              summary: `Multiple SIMs detected in ${ef.original_name} [${sheet.sheetName}]: ${imsiSet.size} unique IMSIs observed (${imsiList}).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}!imsi_summary`,
                  raw_excerpt: `UniqueIMSIs=${imsiSet.size} [${imsiList}] across ${totalCalls} calls`,
                },
              ],
              metadata: { sheet_name: sheet.sheetName, unique_imsi_count: imsiSet.size, imsis: [...imsiSet].slice(0, 10) },
            });
          }

          if (topPeer && totalCalls >= 10 && topPeer[1] / totalCalls >= 0.25) {
            findings.push({
              finding_id: `FND-CDR-BURST-${ef.file_id}-${safeSheet}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "MEDIUM",
              uncertainty_reason: "High call concentration on a single contact warrants checking whether it is a repeat handler/suspect or benign family contact.",
              summary: `Contact concentration in ${ef.original_name} [${sheet.sheetName}]: ${topPeer[0]} accounts for ${topPeer[1]}/${totalCalls} calls (${Math.round((topPeer[1] / totalCalls) * 100)}%).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}!top_contact`,
                  raw_excerpt: `TopContact=${topPeer[0]}, Calls=${topPeer[1]}/${totalCalls}`,
                },
              ],
              metadata: { sheet_name: sheet.sheetName, top_contact: topPeer[0], top_contact_calls: topPeer[1], total_calls: totalCalls },
            });
          }

          if (totalCalls > 0) {
            const topStr = topPeer ? ` · Top contact: ${topPeer[0]} (${topPeer[1]} calls)` : "";
            const imeiStr = imeiSet.size > 0 ? ` · ${imeiSet.size} IMEI(s)` : "";
            const towerStr = towerSet.size > 0 ? ` · ${towerSet.size} tower/cell ID(s)` : "";
            const durMin = Math.round(totalDurSec / 60);
            findings.push({
              finding_id: `FND-CDR-SUM-${ef.file_id}-${safeSheet}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "MEDIUM",
              uncertainty_reason: "CDR overview parsed locally on-device. Pair with a WhatsApp export or Bank CSV to detect silence gaps during calls.",
              summary: `CDR Summary (${ef.original_name} · ${sheet.sheetName}): ${totalCalls} call record(s), ${contactCounts.size} unique number(s), ${durMin} min total${topStr}${imeiStr}${towerStr}.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}!${totalCalls}_rows`,
                  raw_excerpt: `Span=${firstDate || "n/a"} → ${lastDate || "n/a"} | Headers=[${detectedHeaders}]`,
                },
              ],
              metadata: {
                sheet_name: sheet.sheetName,
                total_calls: totalCalls,
                unique_contacts: contactCounts.size,
                total_duration_sec: Math.round(totalDurSec),
                unique_imeis: imeiSet.size,
                imeis: [...imeiSet].slice(0, 6),
                unique_imsis: imsiSet.size,
                unique_towers: towerSet.size,
                towers_sample: [...towerSet].slice(0, 6),
                top_contact: topPeer ? topPeer[0] : null,
                top_contact_calls: topPeer ? topPeer[1] : 0,
              },
            });
          } else {
            findings.push({
              finding_id: `FND-CDR-EMPTY-${ef.file_id}-${safeSheet}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "INCONCLUSIVE",
              uncertainty_reason: "Sheet was read locally, but its column names did not match standard CDR fields.",
              summary: `${ef.original_name} [${sheet.sheetName}]: Read ${sheet.nonEmptyLineCount} line(s), 0 standard call rows (headers: ${detectedHeaders || "none"}).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}`,
                  raw_excerpt: sheet.rawCsv.slice(0, 220).replace(/\r?\n/g, " | "),
                },
              ],
              metadata: { sheet_name: sheet.sheetName, headers: detectedHeaders },
            });
          }
        } else if (sheet.role === "WHATSAPP_TXT" || sheet.role === "GENERIC_SHEET") {
          const blob = sheet.rawCsv;
          const fwHits = scanTextForFirewallAlerts(blob.slice(0, 200_000), `sheet:${sheet.sheetName}`);
          for (let fwIdx = 0; fwIdx < fwHits.length; fwIdx++) {
            const fw = fwHits[fwIdx];
            findings.push({
              finding_id: `FND-FW-${ef.file_id}-${safeSheet}-${fwIdx + 1}`,
              category: "EVIDENCE_FIREWALL_ALERT",
              is_alert: true,
              confidence: "HIGH",
              summary: `${fw.attack_type} in ${ef.original_name} [${sheet.sheetName}]: ${fw.explanation}`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: fw.locator,
                  raw_excerpt: fw.raw_excerpt,
                },
              ],
              metadata: { sheet_name: sheet.sheetName, attack_type: fw.attack_type, severity: fw.severity },
            });
          }

          // Check generic/SMS sheets for UTR claims against the shared bank ledger + slang
          let utrHits = 0;
          sheet.rows.forEach((row, idx) => {
            const rowText = Object.values(row).join(" ").trim();
            if (!rowText) return;
            const rowNum = idx + 2;
            const loc = sheetLoc(ef.original_name, sheet.sheetName, rowNum);
            const utr = extractUtr(rowText);
            const amt = extractInr(rowText);
            const slang = extractCodedSlang(rowText);
            if (utr) {
              utrHits += 1;
              if (bankLedger.has(utr) && amt !== null) {
                const b = bankLedger.get(utr)!;
                if (Math.abs(b.amountInr - amt) > 1) {
                  findings.push({
                    finding_id: `FND-CONTRA-${ef.file_id}-${safeSheet}-${utr}`,
                    category: "CONTRADICTION",
                    is_alert: true,
                    confidence: "HIGH",
                    summary: `Amount contradiction on ${utr}: ${ef.original_name} [${sheet.sheetName}] row ${rowNum} claims INR ${amt.toLocaleString("en-IN")}, while bank ledger records INR ${b.amountInr.toLocaleString("en-IN")}.`,
                    evidence_pointers: [
                      { file_id: ef.file_id, original_name: ef.original_name, sha256: ef.sha256_hash, locator: loc, raw_excerpt: rowText.slice(0, 180) },
                      { file_id: b.fileId, original_name: b.fileName, sha256: b.sha256, locator: b.locator, raw_excerpt: b.rawExcerpt },
                    ],
                    metadata: { sheet_name: sheet.sheetName, utr_ref: utr, claimed_inr: amt, ledger_inr: b.amountInr },
                  });
                }
              }
            }
            if (slang) {
              findings.push({
                finding_id: `FND-SLANG-${ef.file_id}-${safeSheet}-${rowNum}`,
                category: "CODED_SLANG_CLAIM",
                is_alert: true,
                confidence: "UNCERTAIN",
                uncertainty_reason: `Coded Hinglish term '${slang.phrase}' inside sheet '${sheet.sheetName}' requires human check.`,
                summary: `Coded money slang '${slang.phrase}' in ${ef.original_name} [${sheet.sheetName}] row ${rowNum} (~INR ${slang.candidateInr.toLocaleString("en-IN")}).`,
                evidence_pointers: [{ file_id: ef.file_id, original_name: ef.original_name, sha256: ef.sha256_hash, locator: loc, raw_excerpt: rowText.slice(0, 180) }],
                metadata: { sheet_name: sheet.sheetName, slang_term: slang.phrase, candidate_inr: slang.candidateInr },
              });
            }
          });

          if (isExcelFile(ef.original_name) && sheet.rows.length > 0) {
            findings.push({
              finding_id: `FND-SHEET-SUM-${ef.file_id}-${safeSheet}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "INCONCLUSIVE",
              uncertainty_reason: "Supplementary Excel sheet indexed in the vault and scanned for UTRs, slang, and concealed-text attacks.",
              summary: `Sheet "${sheet.sheetName}" (${ef.original_name}): ${sheet.rows.length} row(s) indexed (${utrHits} UTR hit(s), role: ${sheet.role}).`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `sheet:${sheet.sheetName}`,
                  raw_excerpt: `Headers=[${sheet.headers.slice(0, 8).join(", ")}] | Rows=${sheet.rows.length}`,
                },
              ],
              metadata: { sheet_name: sheet.sheetName, row_count: sheet.rows.length, utr_hits: utrHits, role: sheet.role },
            });
          }
        }
      }
      continue;
    }

    if (ef.source_type === "EMAIL_EML") {
      const text = decodeTextSmart(input.bytes);
      const eml = parseEmailEml(text);
      const parsedTs = parseIndianTimestampToUtc(eml.dateRaw);
      const suspicious = eml.spfFail || eml.dkimFail || eml.dmarcFail || eml.spoofMismatch;
      findings.push({
        finding_id: `FND-EML-${ef.file_id}`,
        category: suspicious ? "METADATA_TAMPER" : "BENIGN_REENCODE_WARNING",
        is_alert: suspicious,
        confidence: suspicious ? "MEDIUM" : "INCONCLUSIVE",
        uncertainty_reason: suspicious
          ? "Email authentication or From/Return-Path domain mismatch detected; inspect full SMTP headers."
          : "Email headers parsed cleanly locally; verify attachments and referenced UTRs against bank records.",
        summary: `${ef.original_name}: From "${eml.from || "?"}" | Subject "${eml.subject || "(no subject)"}" (${eml.receivedCount} hops${eml.attachments.length ? `, ${eml.attachments.length} attachment(s)` : ""}${suspicious ? " — auth/domain mismatch" : ""}).`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: "email:headers",
            raw_excerpt: `From=${eml.from} | Return-Path=${eml.returnPath} | Auth=${eml.authResults || "none"}`,
          },
        ],
        metadata: {
          from: eml.from,
          return_path: eml.returnPath,
          received_hops: eml.receivedCount,
          spf_fail: eml.spfFail,
          dkim_fail: eml.dkimFail,
          dmarc_fail: eml.dmarcFail,
          spoof_mismatch: eml.spoofMismatch,
          attachments: eml.attachments,
        },
      });
      events.push({
        event_id: `EV-EML-${ef.file_id}`,
        file_id: ef.file_id,
        source_type: "EMAIL_EML",
        source_locator: "email:headers",
        raw_excerpt: `${eml.from} -> ${eml.to} | ${eml.subject}`,
        ts_raw: eml.dateRaw || "email:headers",
        ts_utc: parsedTs.isoUtc,
        tz_confidence: parsedTs.isoUtc ? (parsedTs.assumedIst ? "IST_ASSUMED" : "EXACT") : "AMBIGUOUS",
        actor_from: eml.from || null,
        actor_to: eml.to || null,
        event_type: "EMAIL",
      });
    } else if (ef.source_type === "STRUCTURED_LOG") {
      const text = decodeTextSmart(input.bytes);
      const recs = parseStructuredLog(ef.original_name, text);
      let leadCount = 0;
      for (const r of recs) {
        const parsedTs = parseIndianTimestampToUtc(r.tsRaw);
        const utr = extractUtr(r.text) ?? extractNumericRrn(r.text);
        const amt = extractInr(r.text);
        if (r.text.length >= 10 && leadCount < 15) {
          const pred = classifyHinglishIntent(r.text, 0.5);
          if (pred.isSuspiciousLead) {
            leadCount++;
            findings.push({
              finding_id: `FND-SLOG-AI-${ef.file_id}-${r.locator.replace(/\W+/g, "_")}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "UNCERTAIN",
              uncertainty_reason: "Local Hinglish classifier flagged a structured log/chat message; human review required.",
              summary: `AI Semantic Lead (${pred.predictedClass}) in ${ef.original_name} [${r.locator}]: "${r.text.slice(0, 120)}"`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: r.locator,
                  raw_excerpt: r.text.slice(0, 220),
                },
              ],
              metadata: { intent_class: pred.predictedClass, probability: pred.probability },
            });
          }
        }
        events.push({
          event_id: `EV-SLOG-${ef.file_id}-${r.locator.replace(/\W+/g, "_")}`,
          file_id: ef.file_id,
          source_type: "STRUCTURED_LOG",
          source_locator: r.locator,
          raw_excerpt: `${r.actorFrom || "?"}: ${r.text}`.slice(0, 220),
          ts_raw: r.tsRaw || r.locator,
          ts_utc: parsedTs.isoUtc,
          tz_confidence: parsedTs.isoUtc ? (parsedTs.assumedIst ? "IST_ASSUMED" : "EXACT") : "AMBIGUOUS",
          actor_from: r.actorFrom || null,
          actor_to: r.actorTo || null,
          amount_inr: amt,
          utr_ref: utr,
          event_type: r.kind,
        });
      }
      findings.push({
        finding_id: `FND-SLOG-SUM-${ef.file_id}`,
        category: "BENIGN_REENCODE_WARNING",
        is_alert: false,
        confidence: "INCONCLUSIVE",
        uncertainty_reason: "Structured JSON/JSONL/XML evidence parsed locally.",
        summary: `${ef.original_name}: Indexed ${recs.length} structured record(s) (${leadCount} AI semantic lead(s)).`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: `structured:${recs.length}_records`,
            raw_excerpt: `Records=${recs.length}, AILeads=${leadCount}`,
          },
        ],
        metadata: { record_count: recs.length, ai_leads: leadCount },
      });
    } else if (ef.source_type === "DOCX_DOC") {
      const docxText = await extractDocxText(input.bytes);
      const utr = extractUtr(docxText) ?? extractNumericRrn(docxText);
      const amt = extractInr(docxText);
      const fwHits = scanTextForFirewallAlerts(docxText, "docx:body");
      for (const a of fwHits) {
        findings.push({
          finding_id: `FND-FW-DOCX-${ef.file_id}-${a.attack_type}`,
          category: "EVIDENCE_FIREWALL_ALERT",
          is_alert: true,
          confidence: a.severity === "CRITICAL" ? "HIGH" : "MEDIUM",
          summary: `Evidence Firewall (${a.attack_type}) in ${ef.original_name}: ${a.explanation}`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: a.locator,
              raw_excerpt: a.raw_excerpt,
            },
          ],
          metadata: { attack_type: a.attack_type },
        });
      }
      if (utr && !bankLedger.has(utr)) {
        findings.push({
          finding_id: `FND-DOCX-UTR-${ef.file_id}-${utr}`,
          category: "UNVERIFIED_UTR",
          is_alert: true,
          confidence: "MEDIUM",
          uncertainty_reason: "Reference mentioned in DOCX was not found in uploaded bank ledger rows.",
          summary: `Reference ${utr} cited in ${ef.original_name} is missing from uploaded bank statements.`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: "docx:body",
              raw_excerpt: docxText.slice(0, 220),
            },
          ],
          metadata: { utr_ref: utr, claimed_inr: amt },
        });
      }
      findings.push({
        finding_id: `FND-DOCX-SUM-${ef.file_id}`,
        category: "BENIGN_REENCODE_WARNING",
        is_alert: false,
        confidence: "INCONCLUSIVE",
        uncertainty_reason: "DOCX text extracted locally via word/document.xml.",
        summary: `${ef.original_name}: Extracted ${docxText.length} characters locally${utr ? ` (ref ${utr})` : ""}.`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: "docx:body",
            raw_excerpt: docxText.slice(0, 220) || "(empty document)",
          },
        ],
        metadata: { char_count: docxText.length, utr_ref: utr },
      });
    } else if (ef.source_type === "WHATSAPP_TXT") {
      const lines = decodeUtf8(input.bytes).split(/\r?\n/);
      lines.forEach((rawLine, idx) => {
        const lineNum = idx + 1;
        const trimmed = rawLine.trim();
        const m = WA_LINE_RE.exec(trimmed);
        if (!m) return;
        const [, dateS, timeS, sender, body] = m;
        const utr = extractUtr(body);
        const amt = extractInr(body);
        const slang = extractCodedSlang(body);

        events.push({
          event_id: `EV-WA-${ef.file_id}-${lineNum}`,
          file_id: ef.file_id,
          source_type: ef.source_type,
          source_locator: `line:${lineNum}`,
          raw_excerpt: trimmed,
          ts_raw: `${dateS} ${timeS} IST`,
          ts_utc: (() => {
            const dm = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(dateS.trim());
            const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(timeS.trim());
            if (!dm || !tm) return null;
            let yr = Number(dm[3]);
            if (yr < 100) yr += 2000;
            let day = Number(dm[1]);
            let month = Number(dm[2]);
            if (month > 12 && day <= 12) {
              // US-locale MM/DD/YYYY export
              const tmp = day;
              day = month;
              month = tmp;
            }
            if (month < 1 || month > 12 || day < 1 || day > 31) return null;
            let hr = Number(tm[1]);
            const mn = Number(tm[2]);
            const sc = Number(tm[3] ?? 0);
            const ap = (tm[4] ?? "").toLowerCase();
            if (ap === "pm" && hr < 12) hr += 12;
            if (ap === "am" && hr === 12) hr = 0;
            const istMs = Date.UTC(yr, month - 1, day, hr, mn, sc) - 5.5 * 3600_000;
            return Number.isNaN(istMs) ? null : new Date(istMs).toISOString();
          })(),
          tz_confidence: "IST_ASSUMED",
          actor_from: sender.trim(),
          amount_inr: amt,
          utr_ref: utr,
          event_type: "CHAT_MSG",
        });

        if (slang) {
          findings.push({
            finding_id: `FND-SLANG-${ef.file_id}-${lineNum}`,
            category: "CODED_SLANG_CLAIM",
            is_alert: true,
            confidence: "UNCERTAIN",
            uncertainty_reason: `Coded Hinglish term '${slang.phrase}' requires human dialect confirmation (candidate INR ${slang.candidateInr.toLocaleString("en-IN")}).`,
            summary: `Coded money slang '${slang.phrase}' in ${ef.original_name} line ${lineNum} (~INR ${slang.candidateInr.toLocaleString("en-IN")}) flagged for human review.`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: `line:${lineNum}`,
                raw_excerpt: trimmed,
              },
            ],
            metadata: {
              slang_term: slang.phrase,
              candidate_inr: slang.candidateInr,
              sender: sender.trim(),
            },
          });
        } else {
          const aiPred = classifyHinglishIntent(body);
          if (aiPred.isSuspiciousLead) {
            findings.push({
              finding_id: `FND-AI-INTENT-${ef.file_id}-${lineNum}`,
              category: "AI_SEMANTIC_LEAD",
              is_alert: true,
              confidence: "UNCERTAIN",
              uncertainty_reason: `Local Hinglish intent model (${aiPred.modelId}, 5-fold CV F1=${aiPred.cvMacroF1}) flagged '${aiPred.predictedClass}' at ${Math.round(aiPred.probability * 100)}% probability. Human verification required.`,
              summary: `AI Semantic Lead (${aiPred.predictedClass}, ${Math.round(aiPred.probability * 100)}%) in ${ef.original_name} line ${lineNum}: "${body.slice(0, 90)}"`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `line:${lineNum}`,
                  raw_excerpt: trimmed,
                },
              ],
              metadata: {
                model_id: aiPred.modelId,
                intent_class: aiPred.predictedClass,
                probability: aiPred.probability,
                matched_terms: aiPred.matchedTerms,
                cv_macro_f1: aiPred.cvMacroF1,
                sender: sender.trim(),
              },
            });
          }
        }

        if (utr && bankLedger.size > 0 && !bankLedger.has(utr)) {
          findings.push({
            finding_id: `FND-UNV-UTR-${ef.file_id}-${utr}`,
            category: "UNVERIFIED_UTR",
            is_alert: true,
            confidence: "HIGH",
            summary: `Unverified UTR ${utr}: referenced in ${ef.original_name} line ${lineNum}, but absent from all uploaded bank statement CSV entries (${bankLedger.size} checked).`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: `line:${lineNum}`,
                raw_excerpt: trimmed,
              },
            ],
            metadata: { utr_ref: utr, claimed_inr: amt, ledger_entries_checked: bankLedger.size },
          });
        } else if (utr && amt !== null && bankLedger.has(utr)) {
          const b = bankLedger.get(utr)!;
          if (Math.abs(b.amountInr - amt) > 1) {
            findings.push({
              finding_id: `FND-CONTRA-${ef.file_id}-${utr}`,
              category: "CONTRADICTION",
              is_alert: true,
              confidence: "HIGH",
              summary: `Amount contradiction on ${utr}: ${ef.original_name} line ${lineNum} claims INR ${amt.toLocaleString("en-IN")}, but bank ledger records INR ${b.amountInr.toLocaleString("en-IN")}.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `line:${lineNum}`,
                  raw_excerpt: trimmed,
                },
                {
                  file_id: b.fileId,
                  original_name: b.fileName,
                  sha256: b.sha256,
                  locator: b.locator,
                  rawExcerpt: b.rawExcerpt,
                  raw_excerpt: b.rawExcerpt,
                } as EvidencePointer,
              ],
              metadata: { utr_ref: utr, claimed_inr: amt, ledger_inr: b.amountInr },
            });
          }
        }
      });
    } else if (ef.source_type === "PDF_DOC") {
      const latin1 = decodeLatin1(input.bytes);
      const { text: extractedText, firewallAlerts } = await inspectPdfNativeWithFirewall(input.bytes);
      for (let fwIdx = 0; fwIdx < firewallAlerts.length; fwIdx++) {
        const fw = firewallAlerts[fwIdx];
        findings.push({
          finding_id: `FND-FW-${ef.file_id}-${fwIdx + 1}`,
          category: "EVIDENCE_FIREWALL_ALERT",
          is_alert: true,
          confidence: "HIGH",
          summary: `${fw.attack_type}: ${fw.explanation}`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: fw.locator,
              raw_excerpt: fw.raw_excerpt,
            },
          ],
          metadata: {
            attack_type: fw.attack_type,
            severity: fw.severity,
            ...(fw.details ?? {}),
          },
        });
      }
      const prodMatch = /\/Producer\s*\(([^)]{1,120})\)/.exec(latin1);
      const producer = prodMatch ? prodMatch[1] : "";
      const editorHit = /canva|photoshop|illustrator|gimp|ilovepdf|sejda|foxit|pdf editor/i.exec(
        producer || latin1
      );
      const deltaHrs = parsePdfDateDeltaHours(latin1);
      const hasCourier = /\/Courier/i.test(latin1) && /\/Helvetica/i.test(latin1);
      const pdfUtr = extractUtr(extractedText) ?? extractUtr(latin1);
      const pdfAmt = extractInr(extractedText) ?? extractInr(latin1);
      const strongTamper = Boolean(editorHit);
      const weakSignal = !strongTamper && ((deltaHrs !== null && deltaHrs > 24) || hasCourier);

      const ptrs: EvidencePointer[] = [
        {
          file_id: ef.file_id,
          original_name: ef.original_name,
          sha256: ef.sha256_hash,
          locator: "pdf:metadata+font_dictionary",
          raw_excerpt: `Producer='${producer || (editorHit ? editorHit[0] : "Standard")}', ModDelta=${deltaHrs !== null ? `${deltaHrs}h` : "unrecorded"}, MixedCourierOverlay=${hasCourier}`,
        },
      ];
      if (pdfUtr && bankLedger.size > 0 && !bankLedger.has(pdfUtr)) {
        findings.push({
          finding_id: `FND-UNV-UTR-${ef.file_id}-${pdfUtr}`,
          category: "UNVERIFIED_UTR",
          is_alert: true,
          confidence: "HIGH",
          summary: `Unverified UTR ${pdfUtr}: extracted from ${ef.original_name}, but absent from all uploaded bank statement CSV entries (${bankLedger.size} checked).`,
          evidence_pointers: ptrs,
          metadata: { utr_ref: pdfUtr, claimed_inr: pdfAmt, ledger_entries_checked: bankLedger.size },
        });
      } else if (pdfUtr && bankLedger.has(pdfUtr)) {
        const b = bankLedger.get(pdfUtr)!;
        ptrs.push({
          file_id: b.fileId,
          original_name: b.fileName,
          sha256: b.sha256,
          locator: b.locator,
          raw_excerpt: b.rawExcerpt,
        });
        if (pdfAmt !== null && Math.abs(b.amountInr - pdfAmt) > 1) {
          findings.push({
            finding_id: `FND-CONTRA-${ef.file_id}-${pdfUtr}`,
            category: "CONTRADICTION",
            is_alert: true,
            confidence: "HIGH",
            summary: `Amount contradiction on ${pdfUtr}: ${ef.original_name} claims INR ${pdfAmt.toLocaleString("en-IN")}, but bank ledger records INR ${b.amountInr.toLocaleString("en-IN")}.`,
            evidence_pointers: ptrs,
            metadata: { utr_ref: pdfUtr, claimed_inr: pdfAmt, ledger_inr: b.amountInr },
          });
        }
      }

      findings.push({
        finding_id: `FND-PDF-${ef.file_id}`,
        category: strongTamper ? "METADATA_TAMPER" : "BENIGN_REENCODE_WARNING",
        is_alert: strongTamper,
        confidence: strongTamper ? "HIGH" : weakSignal ? "UNCERTAIN" : "INCONCLUSIVE",
        uncertainty_reason: strongTamper
          ? null
          : weakSignal
            ? "PDF has a modification date >24h after creation or mixed Courier/Helvetica fonts — common in normal re-saves, verify manually."
            : "No obvious PDF editor signature detected in byte dictionary; verify UTR against bank CSV.",
        summary: strongTamper
          ? `PDF editor signature in ${ef.original_name}: Producer='${producer || editorHit?.[0]}'${deltaHrs !== null ? `, ModDate +${deltaHrs}h` : ""}.`
          : `PDF ${ef.original_name} hashed cleanly with no Canva/Photoshop/GIMP editor signature.`,
        evidence_pointers: ptrs,
        metadata: {
          producer: producer || editorHit?.[0] || "Standard PDF",
          mod_delta_hours: deltaHrs,
          utr_ref: pdfUtr,
          claimed_inr: pdfAmt,
          weak_signal: weakSignal,
        },
      });
    } else if (ef.source_type === "AUDIO_WAV") {
      const parsed = parseWavPcm(input.bytes);
      const enf = parsed
        ? analyzePcmSamples(parsed.samples, parsed.sampleRate)
        : {
            reliable: false,
            gridFamilyHz: null,
            harmonicUsedHz: 50,
            snrDbMedian: 0,
            timesSec: [],
            freqsHz50Scale: [],
            splices: [],
            activeLeakWindows: [],
          };
      enfTracesByFileId[ef.file_id] = enf;

      if (!enf.reliable) {
        findings.push({
          finding_id: `FND-ENF-LOW-${ef.file_id}`,
          category: "ENF_LOW_SNR_INCONCLUSIVE",
          is_alert: false,
          confidence: "INCONCLUSIVE",
          uncertainty_reason:
            "Background 50/60 Hz mains hum is below 6.5 dB SNR floor; timestamp & grid location suppressed to prevent false guesses.",
          summary: `${ef.original_name}: ENF hum below threshold (SNR=${enf.snrDbMedian.toFixed(1)} dB < 6.5 dB). Marked inconclusive.`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: "audio:0s-end",
              raw_excerpt: `BestHarmonic=${enf.harmonicUsedHz}Hz, MedianSNR=${enf.snrDbMedian.toFixed(2)}dB (<6.5dB)`,
            },
          ],
          metadata: { snr_db_median: enf.snrDbMedian, harmonic_used_hz: enf.harmonicUsedHz },
        });
      } else if (enf.splices.length > 0) {
        for (let spIdx = 0; spIdx < enf.splices.length; spIdx++) {
          const sp = enf.splices[spIdx];
          findings.push({
            finding_id: spIdx === 0 ? `FND-ENF-CUT-${ef.file_id}` : `FND-ENF-CUT-${ef.file_id}-${spIdx + 1}`,
            category: "ENF_SPLICE_DETECTED",
            is_alert: true,
            confidence: "MEDIUM",
            uncertainty_reason:
              "ENF discontinuity may indicate a splice/cut, recorder pause-resume, or codec packet drop; corroborate with waveform & container.",
            summary: `Candidate ENF discontinuity in ${ef.original_name} near ${sp.cutSec}s (${enf.gridFamilyHz} Hz grid jump Δf=${sp.deltaHz} Hz; corroborate with waveform).`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: `audio:sec_${sp.cutSec}`,
                raw_excerpt: `Grid=${enf.gridFamilyHz}Hz (${enf.harmonicUsedHz}Hz harmonic), Cut=${sp.cutSec}s, ${sp.beforeHz}Hz -> ${sp.afterHz}Hz`,
              },
            ],
            metadata: {
              cut_sec: sp.cutSec,
              delta_hz: sp.deltaHz,
              grid_family_hz: enf.gridFamilyHz,
              snr_db_median: enf.snrDbMedian,
            },
          });
        }
      } else {
        const gridMatch =
          gridLog && enf.gridFamilyHz === 50 && enf.freqsHz50Scale.length >= 15
            ? matchEnfToGridTs(
                enf.freqsHz50Scale.slice(2, -2),
                gridLog.freqs,
                gridLog.timestamps,
                0.75,
                enf.timesSec[2] ?? 0
              )
            : null;
        findings.push({
          finding_id: `FND-ENF-OK-${ef.file_id}`,
          category: "ENF_TIMESTAMP_RECOVERED",
          is_alert: false,
          confidence: gridMatch?.matched ? "HIGH" : gridLog ? "MEDIUM" : "INCONCLUSIVE",
          uncertainty_reason: gridMatch?.matched
            ? null
            : gridLog
              ? "Grid log was supplied, but no window exceeded r >= 0.75 correlation."
              : "No reference grid log CSV was uploaded; mains hum presence is verified, but timestamp cannot be recovered without a grid log.",
          summary: gridMatch?.matched
            ? `${ef.original_name}: 50 Hz ENF matched reference grid log at ${gridMatch.matchedStartIso} (r = ${gridMatch.correlationR}, z = ${gridMatch.zScore ?? "n/a"}, 0 splices).`
            : `${ef.original_name}: Continuous ${enf.gridFamilyHz} Hz indoor mains hum detected (${enf.harmonicUsedHz} Hz harmonic, SNR ${enf.snrDbMedian} dB, 0 splices).${gridLog ? "" : " Upload a grid log CSV to match timestamp."}`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: "audio:0s-end",
              raw_excerpt: gridMatch?.matched
                ? `Grid=${enf.gridFamilyHz}Hz, r=${gridMatch.correlationR}, start=${gridMatch.matchedStartIso}`
                : `Continuous ${enf.gridFamilyHz}Hz grid lock, SNR=${enf.snrDbMedian}dB, Splices=0`,
            },
          ],
          metadata: {
            correlation_r: gridMatch?.correlationR ?? null,
            matched_start_iso: gridMatch?.matchedStartIso ?? null,
            offset_sec: gridMatch?.offsetSec ?? null,
            z_score: gridMatch?.zScore ?? null,
            harmonic_used_hz: enf.harmonicUsedHz,
            grid_family_hz: enf.gridFamilyHz,
            snr_db_median: enf.snrDbMedian,
          },
        });
      }
    } else if (ef.source_type === "VIDEO_MP4") {
      const vrep = inspectVideoBytes(input.bytes);
      videoReportsByFileId[ef.file_id] = vrep;
      const encStr = vrep.encoderSignatures.join(", ");
      const hasGps = Boolean(vrep.gpsCoordinates);
      const bs = vrep.bitstream;
      const g1 = bs?.recoveredPreTranscodeGopG1 ?? null;
      const g2 = bs?.secondaryGopG2 ?? null;
      const avcLabel = bs?.avcProfileName ?? null;
      const gopClause =
        g1 && g2
          ? ` Double-GOP ghost recovered: G1≈${g1}f inside G2=${g2}f (z=${bs?.doubleGopZ}).`
          : g2
            ? ` Keyframe GOP G2=${g2}f.`
            : "";
      const avcClause = avcLabel ? ` [${avcLabel}]` : "";
      findings.push({
        finding_id: `FND-VID-${ef.file_id}`,
        category: "VIDEO_GRID_PRIVACY_AUDIT",
        is_alert: hasGps,
        confidence: hasGps ? "HIGH" : g1 ? "UNCERTAIN" : "INCONCLUSIVE",
        uncertainty_reason: hasGps
          ? null
          : "Container GPS atom stripped by encoder; inspect ISO-BMFF GOP/SEI bitstream and the interactive 0.5x Slow-Mo 50/60 Hz Video HUD.",
        summary: hasGps
          ? `Video ${ef.original_name}${avcClause} leaks exact ISO-6709 GPS coordinates (${vrep.gpsCoordinates}) in container metadata (${encStr}).${gopClause}`
          : `Video ${ef.original_name}${avcClause} GPS stripped (${encStr}).${gopClause} Run live 0.5x 50/100 Hz Audio & Optical Scanline HUD for grid zone & cut windows.`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: hasGps ? `mp4:byte_${vrep.gpsByteOffset}` : "mp4:moov/udta+stbl",
            raw_excerpt: `GPS=${vrep.gpsCoordinates ?? "STRIPPED"} | Encoder=${encStr} | Profile=${avcLabel ?? "n/a"} | G2=${g2 ?? "n/a"} | G1_ghost=${g1 ?? "NONE"}`,
          },
        ],
        metadata: {
          gps_coordinates: vrep.gpsCoordinates,
          gps_byte_offset: vrep.gpsByteOffset,
          encoder_signatures: vrep.encoderSignatures,
          gps_stripped_by_platform: vrep.gpsStrippedByPlatform,
          major_brand: bs?.majorBrand ?? null,
          avc_profile_name: avcLabel,
          sei_encoder_head: bs?.seiEncoderHead ?? null,
          secondary_gop_g2: g2,
          recovered_pre_transcode_gop_g1: g1,
          double_gop_z: bs?.doubleGopZ ?? 0,
        },
      });

      // Automatic in-browser audio-track 50/100/150/200 Hz ENF cut/splice check for uploaded videos
      if (typeof window !== "undefined") {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            const ctx = new AudioCtx();
            try {
              const copy = input.bytes.buffer.slice(
                input.bytes.byteOffset,
                input.bytes.byteOffset + input.bytes.byteLength
              ) as ArrayBuffer;
              const audioBuf = await ctx.decodeAudioData(copy);
              const sr = audioBuf.sampleRate;
              const len = audioBuf.length;
              const mono = new Float32Array(len);
              const nCh = audioBuf.numberOfChannels;
              for (let c = 0; c < nCh; c++) {
                const ch = audioBuf.getChannelData(c);
                for (let i = 0; i < len; i++) mono[i] += ch[i] / nCh;
              }
              const decim = sr > 2000 ? Math.max(1, Math.floor(sr / 1000)) : 1;
              let filtered = mono;
              if (decim > 1 && sr > 600) {
                const fc = 260;
                const k = Math.tan((Math.PI * fc) / sr);
                const k2 = k * k;
                const cur = new Float32Array(mono);
                for (const invQ of [1 / 0.5411961, 1 / 1.306563]) {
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
                    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
                    cur[i] = y0;
                  }
                }
                filtered = cur;
              }
              const decimated = new Float32Array(Math.floor(filtered.length / decim));
              for (let i = 0; i < decimated.length; i++) decimated[i] = filtered[i * decim];

              const vidEnf = analyzePcmSamples(decimated, sr / decim);
              enfTracesByFileId[ef.file_id] = vidEnf;

              if (!vidEnf.reliable) {
                findings.push({
                  finding_id: `FND-VID-ENF-LOW-${ef.file_id}`,
                  category: "ENF_LOW_SNR_INCONCLUSIVE",
                  is_alert: false,
                  confidence: "INCONCLUSIVE",
                  uncertainty_reason:
                    "Video audio track lacks reliable 50/60 Hz mains hum (< 6.5 dB SNR); normal for outdoor scenes or heavy compression.",
                  summary: `${ef.original_name}: Video audio ENF hum below threshold (SNR=${vidEnf.snrDbMedian.toFixed(1)} dB < 6.5 dB). Marked inconclusive.`,
                  evidence_pointers: [
                    {
                      file_id: ef.file_id,
                      original_name: ef.original_name,
                      sha256: ef.sha256_hash,
                      locator: "video:audio_track_0s-end",
                      raw_excerpt: `BestHarmonic=${vidEnf.harmonicUsedHz}Hz, MedianSNR=${vidEnf.snrDbMedian.toFixed(2)}dB (<6.5dB)`,
                    },
                  ],
                  metadata: { snr_db_median: vidEnf.snrDbMedian, harmonic_used_hz: vidEnf.harmonicUsedHz },
                });
              } else if (vidEnf.splices.length > 0) {
                for (let spIdx = 0; spIdx < vidEnf.splices.length; spIdx++) {
                  const sp = vidEnf.splices[spIdx];
                  findings.push({
                    finding_id:
                      spIdx === 0
                        ? `FND-VID-ENF-CUT-${ef.file_id}`
                        : `FND-VID-ENF-CUT-${ef.file_id}-${spIdx + 1}`,
                    category: "ENF_SPLICE_DETECTED",
                    is_alert: true,
                    confidence: "MEDIUM",
                    uncertainty_reason:
                      "Sudden 50/60 Hz frequency jump in the video's audio track indicates a likely cut, splice, or recording pause; inspect the highlighted curve.",
                    summary: `Candidate video edit/cut in ${ef.original_name} near ${sp.cutSec}s (${vidEnf.gridFamilyHz} Hz grid jump Δf=${sp.deltaHz} Hz: ${sp.beforeHz} → ${sp.afterHz} Hz).`,
                    evidence_pointers: [
                      {
                        file_id: ef.file_id,
                        original_name: ef.original_name,
                        sha256: ef.sha256_hash,
                        locator: `video:audio_sec_${sp.cutSec}`,
                        raw_excerpt: `Grid=${vidEnf.gridFamilyHz}Hz (${vidEnf.harmonicUsedHz}Hz), Cut=${sp.cutSec}s, ${sp.beforeHz}Hz -> ${sp.afterHz}Hz (Δ${sp.deltaHz}Hz)`,
                      },
                    ],
                    metadata: {
                      cut_sec: sp.cutSec,
                      delta_hz: sp.deltaHz,
                      grid_family_hz: vidEnf.gridFamilyHz,
                      harmonic_used_hz: vidEnf.harmonicUsedHz,
                      snr_db_median: vidEnf.snrDbMedian,
                    },
                  });
                }
              } else {
                findings.push({
                  finding_id: `FND-VID-ENF-OK-${ef.file_id}`,
                  category: "ENF_TIMESTAMP_RECOVERED",
                  is_alert: false,
                  confidence: "MEDIUM",
                  uncertainty_reason:
                    "Continuous power-grid frequency detected with 0 sudden jumps; open the 50 Hz ENF Lab to match exact IST timestamp.",
                  summary: `${ef.original_name}: Continuous ${vidEnf.gridFamilyHz} Hz indoor power-grid hum detected (${vidEnf.harmonicUsedHz} Hz harmonic, SNR ${vidEnf.snrDbMedian.toFixed(1)} dB, 0 sudden cuts).`,
                  evidence_pointers: [
                    {
                      file_id: ef.file_id,
                      original_name: ef.original_name,
                      sha256: ef.sha256_hash,
                      locator: "video:audio_track_0s-end",
                      raw_excerpt: `Continuous ${vidEnf.gridFamilyHz}Hz grid lock (${vidEnf.harmonicUsedHz}Hz), SNR=${vidEnf.snrDbMedian.toFixed(1)}dB, Splices=0`,
                    },
                  ],
                  metadata: {
                    grid_family_hz: vidEnf.gridFamilyHz,
                    harmonic_used_hz: vidEnf.harmonicUsedHz,
                    snr_db_median: vidEnf.snrDbMedian,
                  },
                });
              }
            } finally {
              await ctx.close().catch(() => {});
            }
          } catch {
            // Video has no decodable audio track; container audit finding already emitted
          }
        }
      }
    } else if (ef.source_type === "IMAGE") {
      const svgHead = decodeTextSmart(input.bytes, 512);
      if (looksLikeSvg(ef.original_name, svgHead)) {
        const rawSvg = decodeTextSmart(input.bytes);
        const srep = inspectSvgContent(rawSvg);
        const hasActive = srep.activeContentAlerts.length > 0;
        const hasHidden = srep.hiddenTextAlerts.length > 0;
        const hasEditor = srep.editorSignatures.length > 0;

        if (hasActive || hasHidden) {
          findings.push({
            finding_id: `FND-SVG-FW-${ef.file_id}`,
            category: "EVIDENCE_FIREWALL_ALERT",
            is_alert: true,
            confidence: hasActive ? "HIGH" : "MEDIUM",
            uncertainty_reason:
              "SVG is active XML vector markup — never render inline. Inspect raw XML before trusting visual output.",
            summary: `SVG security/firewall alert in ${ef.original_name}: ${[...srep.activeContentAlerts, ...srep.hiddenTextAlerts].join(", ")}.`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: "svg:xml_markup",
                raw_excerpt: rawSvg.slice(0, 260),
              },
            ],
            metadata: {
              attack_type: hasActive ? "SVG_ACTIVE_CONTENT" : "HIDDEN_SVG_TEXT_LAYER",
              active_alerts: srep.activeContentAlerts,
              hidden_alerts: srep.hiddenTextAlerts,
            },
          });
        }

        const fwTextHits = srep.extractedText
          ? scanTextForFirewallAlerts(srep.extractedText, "svg:text_nodes")
          : [];
        for (const a of fwTextHits) {
          findings.push({
            finding_id: `FND-SVG-TXTFW-${ef.file_id}-${a.attack_type}`,
            category: "EVIDENCE_FIREWALL_ALERT",
            is_alert: true,
            confidence: a.severity === "CRITICAL" ? "HIGH" : "MEDIUM",
            summary: `Evidence Firewall (${a.attack_type}) in SVG text of ${ef.original_name}: ${a.explanation}`,
            evidence_pointers: [
              {
                file_id: ef.file_id,
                original_name: ef.original_name,
                sha256: ef.sha256_hash,
                locator: a.locator,
                raw_excerpt: a.raw_excerpt,
              },
            ],
            metadata: { attack_type: a.attack_type },
          });
        }

        const svgUtr = srep.extractedText
          ? extractUtr(srep.extractedText) ?? extractNumericRrn(srep.extractedText)
          : null;
        const svgAmt = srep.extractedText ? extractInr(srep.extractedText) : null;
        if (svgUtr) {
          const b = bankLedger.get(svgUtr.toUpperCase());
          if (!b) {
            findings.push({
              finding_id: `FND-SVG-UTR-${ef.file_id}-${svgUtr}`,
              category: "UNVERIFIED_UTR",
              is_alert: true,
              confidence: "MEDIUM",
              uncertainty_reason: "Reference found inside SVG <text> nodes is missing from uploaded bank statements.",
              summary: `Reference ${svgUtr} inside SVG ${ef.original_name} not found in bank ledger.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: "svg:text_nodes",
                  raw_excerpt: srep.extractedText.slice(0, 220),
                },
              ],
              metadata: { utr_ref: svgUtr, claimed_inr: svgAmt },
            });
          } else if (svgAmt !== null && Math.abs(b.amountInr - svgAmt) > 1) {
            findings.push({
              finding_id: `FND-SVG-CONTRA-${ef.file_id}-${svgUtr}`,
              category: "CONTRADICTION",
              is_alert: true,
              confidence: "HIGH",
              summary: `Amount contradiction on ${svgUtr}: SVG ${ef.original_name} shows INR ${svgAmt.toLocaleString("en-IN")}, bank shows INR ${b.amountInr.toLocaleString("en-IN")}.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: "svg:text_nodes",
                  raw_excerpt: srep.extractedText.slice(0, 220),
                },
                {
                  file_id: b.fileId,
                  original_name: b.fileName,
                  sha256: b.sha256,
                  locator: b.locator,
                  raw_excerpt: b.rawExcerpt,
                },
              ],
              metadata: { utr_ref: svgUtr, claimed_inr: svgAmt, ledger_inr: b.amountInr },
            });
          }
        }

        findings.push({
          finding_id: `FND-SVG-SUM-${ef.file_id}`,
          category: hasEditor ? "METADATA_TAMPER" : "BENIGN_REENCODE_WARNING",
          is_alert: hasEditor,
          confidence: hasEditor ? "MEDIUM" : "INCONCLUSIVE",
          uncertainty_reason:
            "SVG files are XML vector graphics; JPEG/DCT/ELA checks do not apply. Inspected raw XML safely without inline rendering.",
          summary: `SVG vector ${ef.original_name}: ${hasEditor ? `editor signature (${srep.editorSignatures.join(", ")})` : "no editor tag"} · ${srep.extractedText.length} text chars · ${srep.embeddedRasterCount} embedded raster(s)${svgUtr ? ` · ref ${svgUtr}` : ""}.`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: "svg:xml_markup",
              raw_excerpt: `Editors=[${srep.editorSignatures.join(",") || "none"}] | Active=[${srep.activeContentAlerts.join(",") || "none"}] | Hidden=[${srep.hiddenTextAlerts.join(",") || "none"}] | EmbeddedRasters=${srep.embeddedRasterCount}`,
            },
          ],
          metadata: {
            producer: srep.editorSignatures[0] ?? undefined,
            editor_signatures: srep.editorSignatures,
            embedded_raster_count: srep.embeddedRasterCount,
            width: srep.width,
            height: srep.height,
            is_svg: true,
          },
        });
        continue;
      }

      const headLatin = decodeLatin1(input.bytes, Math.min(input.bytes.length, 65536));
      const jrep = inspectJpegBitstream(input.bytes, ef.original_name);
      const hasExif = jrep.isJpeg ? jrep.hasExifApp1 : headLatin.includes("Exif");
      const nonJpegEditorHit = !jrep.isJpeg && /photoshop|gimp|canva|illustrator|figma/i.test(headLatin);
      const spoofReasons = jrep.isJpeg
        ? jrep.spoofReasons
        : nonJpegEditorHit
          ? ["Embedded PNG/image editor text chunk signature"]
          : [];
      const hasEditorSig = jrep.editorSignatures.length > 0 || nonJpegEditorHit;
      const isTamperOrSpoof = spoofReasons.length > 0;

      let djpegQ1: number | null = null;
      let djpegDetected = false;
      let launderedPatch: {
        x_px: number;
        y_px: number;
        w_px: number;
        h_px: number;
        patch_sq_log_odds: number;
        bg_dq_median_log_odds: number;
        effect_size_d: number;
      } | null = null;

      if (typeof document !== "undefined" && input.objectUrl && jrep.isJpeg) {
        try {
          const pix = await analyzeImagePixels(input.objectUrl, input.bytes);
          if (pix) {
            djpegDetected = pix.djpegDetected;
            djpegQ1 = pix.estimatedPreWaQ1;
            if (pix.djpegLaunderedPatch) {
              launderedPatch = {
                x_px: pix.djpegLaunderedPatch.xPx,
                y_px: pix.djpegLaunderedPatch.yPx,
                w_px: pix.djpegLaunderedPatch.wPx,
                h_px: pix.djpegLaunderedPatch.hPx,
                patch_sq_log_odds: pix.djpegLaunderedPatch.patchSqLogOdds,
                bg_dq_median_log_odds: pix.djpegLaunderedPatch.bgDqMedianLogOdds,
                effect_size_d: pix.djpegLaunderedPatch.effectSizeD,
              };
            }
          }
        } catch {
          // Safe fallback if browser image decode is unavailable
        }
      }

      const baseImgMeta = {
        has_exif: hasExif,
        width: jrep.width || undefined,
        height: jrep.height || undefined,
        sof_type: jrep.isJpeg ? jrep.sofType : "NON_JPEG",
        chroma_subsampling: jrep.isJpeg ? jrep.chromaSubsampling : "N/A",
        estimated_q2: jrep.estimatedQ2,
        wa_profile_compatible: jrep.waProfileCompatible,
        djpeg_detected: djpegDetected,
        estimated_pre_wa_q1: djpegQ1,
      };

      const bitstreamTag =
        jrep.isJpeg && jrep.estimatedQ2 !== null
          ? `${jrep.sofType}, ${jrep.chromaSubsampling}, Q≈${jrep.estimatedQ2}`
          : hasExif
            ? "camera EXIF present"
            : "EXIF stripped";
      const q1Clause =
        djpegDetected && djpegQ1 && jrep.estimatedQ2
          ? ` 8×8 DCT combs recovered pre-recompression Q1≈${djpegQ1} → Q2≈${jrep.estimatedQ2}.`
          : "";

      findings.push({
        finding_id: `FND-IMG-${ef.file_id}`,
        category: isTamperOrSpoof ? "METADATA_TAMPER" : "BENIGN_REENCODE_WARNING",
        is_alert: isTamperOrSpoof,
        confidence: isTamperOrSpoof ? (hasEditorSig ? "HIGH" : "MEDIUM") : "INCONCLUSIVE",
        uncertainty_reason: isTamperOrSpoof
          ? hasEditorSig
            ? null
            : "JPEG bitstream parameters contradict standard WhatsApp media transcoding; verify whether the file was renamed or exported from an editor."
          : "WhatsApp and screenshots strip EXIF/editor tags automatically; missing EXIF neither proves tampering nor guarantees authenticity.",
        summary: isTamperOrSpoof
          ? `JPEG bitstream anomaly in ${ef.original_name} (${bitstreamTag}): ${spoofReasons.join("; ")}.`
          : `Image ${ef.original_name} (${bitstreamTag}) — ${hasExif ? "camera EXIF intact" : "stripped-EXIF JFIF profile"}.${q1Clause} Verify transaction UTR against bank CSV.`,
        evidence_pointers: [
          {
            file_id: ef.file_id,
            original_name: ef.original_name,
            sha256: ef.sha256_hash,
            locator: jrep.isJpeg ? "image:jpeg_dqt_sof_markers" : "image:header_exif",
            raw_excerpt: jrep.isJpeg
              ? `EXIF=${hasExif}, SOF=${jrep.sofType}, Chroma=${jrep.chromaSubsampling}, Q2=${jrep.estimatedQ2 ?? "n/a"}, PreWA_Q1=${djpegQ1 ?? "NONE"}${spoofReasons.length ? `, Reasons=${spoofReasons.join(" | ")}` : ""}`
              : `EXIF=${hasExif}, EditorTag=${hasEditorSig}, Size=${input.bytes.length}B`,
          },
        ],
        metadata: isTamperOrSpoof
          ? {
              ...baseImgMeta,
              producer: hasEditorSig
                ? jrep.editorSignatures.join(", ") || "Image Editor"
                : "Non-WhatsApp JPEG Encoder",
              spoof_reasons: spoofReasons,
            }
          : baseImgMeta,
      });

      if (launderedPatch) {
        findings.push({
          finding_id: `FND-DJPEG-${ef.file_id}`,
          category: "PIXEL_FORENSIC_ANOMALY",
          is_alert: true,
          confidence: "UNCERTAIN",
          uncertainty_reason:
            "8x8 DCT Double-Quantization mismatch indicates a localized single-compressed patch inside a double-compressed background (consistent with editing prior to WhatsApp re-encoding), requiring visual & ledger corroboration.",
          summary: `Pre-recompression edit indicator in ${ef.original_name}: background exhibits Double-JPEG quantization (Q1≈${djpegQ1} → Q2≈${jrep.estimatedQ2}) while patch (${launderedPatch.x_px},${launderedPatch.y_px}, ${launderedPatch.w_px}×${launderedPatch.h_px}) lacks primary Q1 comb artifacts (d=${launderedPatch.effect_size_d}).`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: `image:dct_dq_x${launderedPatch.x_px}_y${launderedPatch.y_px}_${launderedPatch.w_px}x${launderedPatch.h_px}`,
              raw_excerpt: `PreWA_Q1≈${djpegQ1} -> Q2≈${jrep.estimatedQ2} | SingleQ_Patch=(${launderedPatch.x_px},${launderedPatch.y_px},${launderedPatch.w_px}x${launderedPatch.h_px}) | d=${launderedPatch.effect_size_d}`,
            },
          ],
          metadata: {
            ...baseImgMeta,
            anomaly_type: "DJPEG_LAUNDERING_MISMATCH",
            laundered_patch: launderedPatch,
          },
        });
      }

      const aiProv = detectAiProvenance(input.bytes);
      if (aiProv.detected) {
        findings.push({
          finding_id: `FND-AIPROV-${ef.file_id}`,
          category: "AI_PROVENANCE_INDICATOR",
          is_alert: true,
          confidence: "HIGH",
          uncertainty_reason:
            "Embedded AI/C2PA provenance metadata indicates generative AI involvement. Verify the original file and cross-check any payment UTR against official bank records.",
          summary: `AI provenance marker detected in ${ef.original_name}: ${aiProv.signals.join(", ")}.`,
          evidence_pointers: [
            {
              file_id: ef.file_id,
              original_name: ef.original_name,
              sha256: ef.sha256_hash,
              locator: aiProv.locator,
              raw_excerpt: aiProv.excerpt,
            },
          ],
          metadata: {
            ...baseImgMeta,
            has_c2pa: aiProv.hasC2pa,
            has_iptc_ai_source: aiProv.hasIptcAiSource,
            ai_signals: aiProv.signals,
          },
        });
      }

      if (typeof window !== "undefined" && input.objectUrl) {
        try {
          const ocr = await runLocalOcrOnImage(input.objectUrl);
          if (ocr) {
            if (ocr.invoiceMath.mismatch && ocr.invoiceMath.detail) {
              findings.push({
                finding_id: `FND-OCR-MATH-${ef.file_id}`,
                category: "INVOICE_MATH_MISMATCH",
                is_alert: true,
                confidence: "HIGH",
                summary: `Invoice arithmetic mismatch in ${ef.original_name} (via local Tesseract OCR): ${ocr.invoiceMath.detail}`,
                evidence_pointers: [
                  {
                    file_id: ef.file_id,
                    original_name: ef.original_name,
                    sha256: ef.sha256_hash,
                    locator: "image:ocr_invoice_math",
                    raw_excerpt: ocr.invoiceMath.detail,
                  },
                ],
                metadata: {
                  detail: ocr.invoiceMath.detail,
                  subtotal: ocr.invoiceMath.subTotal,
                  total: ocr.invoiceMath.total,
                  expected_total: ocr.invoiceMath.expectedTotal,
                },
              });
            }
            if (ocr.utr && bankLedger.size > 0) {
              const b = bankLedger.get(ocr.utr);
              if (!b) {
                findings.push({
                  finding_id: `FND-OCR-UNV-${ef.file_id}-${ocr.utr}`,
                  category: "UNVERIFIED_UTR",
                  is_alert: true,
                  confidence: "HIGH",
                  summary: `Unverified UTR ${ocr.utr}: extracted via local OCR from ${ef.original_name}, but absent from all uploaded bank statement CSV entries (${bankLedger.size} checked).`,
                  evidence_pointers: [
                    {
                      file_id: ef.file_id,
                      original_name: ef.original_name,
                      sha256: ef.sha256_hash,
                      locator: "image:ocr_utr",
                      raw_excerpt: `OCR UTR=${ocr.utr}${ocr.claimedAmountInr !== null ? `, Amount=INR ${ocr.claimedAmountInr}` : ""}`,
                    },
                  ],
                  metadata: {
                    utr_ref: ocr.utr,
                    claimed_inr: ocr.claimedAmountInr,
                    ledger_entries_checked: bankLedger.size,
                  },
                });
              } else if (
                ocr.claimedAmountInr !== null &&
                Math.abs(b.amountInr - ocr.claimedAmountInr) > 1
              ) {
                findings.push({
                  finding_id: `FND-OCR-CONTRA-${ef.file_id}-${ocr.utr}`,
                  category: "CONTRADICTION",
                  is_alert: true,
                  confidence: "HIGH",
                  summary: `Amount contradiction on ${ocr.utr}: local OCR on ${ef.original_name} reads INR ${ocr.claimedAmountInr.toLocaleString("en-IN")}, but bank ledger records INR ${b.amountInr.toLocaleString("en-IN")}.`,
                  evidence_pointers: [
                    {
                      file_id: ef.file_id,
                      original_name: ef.original_name,
                      sha256: ef.sha256_hash,
                      locator: "image:ocr_amount",
                      raw_excerpt: `OCR UTR=${ocr.utr}, Claimed=INR ${ocr.claimedAmountInr}`,
                    },
                    {
                      file_id: b.fileId,
                      original_name: b.fileName,
                      sha256: b.sha256,
                      locator: b.locator,
                      raw_excerpt: b.rawExcerpt,
                    },
                  ],
                  metadata: {
                    utr_ref: ocr.utr,
                    claimed_inr: ocr.claimedAmountInr,
                    ledger_inr: b.amountInr,
                  },
                });
              }
            }
          }
        } catch {
          // OCR unavailable or failed; preserve header/metadata findings safely
        }
      }
    }
  }

  // Pass 3: Cross-source TIMELINE_GAP detection (>= 3h WhatsApp silence spanning CDR calls or >= INR 10k bank txns)
  const fileById = new Map(files.map((f) => [f.file_id, f]));
  const waDated = events
    .filter((e) => e.source_type === "WHATSAPP_TXT" && e.ts_utc && Number.isFinite(Date.parse(e.ts_utc)))
    .map((e) => ({ ev: e, ms: Date.parse(e.ts_utc!) }))
    .sort((a, b) => a.ms - b.ms);
  const highBankDated = allBankDated.filter((b) => Math.abs(b.amountInr) >= 10_000);

  for (let i = 0; i < waDated.length - 1; i++) {
    const a = waDated[i];
    const b = waDated[i + 1];
    if (a.ev.file_id !== b.ev.file_id) continue;
    const gapHours = (b.ms - a.ms) / 3_600_000;
    if (gapHours < 3.0) continue;
    const hiddenCalls = allCdrDated.filter((c) => c.ms > a.ms && c.ms < b.ms);
    const hiddenTxns = highBankDated.filter((t) => t.ms > a.ms && t.ms < b.ms);
    if (hiddenCalls.length === 0 && hiddenTxns.length === 0) continue;
    const waFile = fileById.get(a.ev.file_id);
    if (!waFile) continue;
    const ptrs: EvidencePointer[] = [
      {
        file_id: waFile.file_id,
        original_name: waFile.original_name,
        sha256: waFile.sha256_hash,
        locator: `${a.ev.source_locator}-${b.ev.source_locator}`,
        raw_excerpt: `${a.ev.raw_excerpt} [...] ${b.ev.raw_excerpt}`,
      },
    ];
    for (const c of hiddenCalls.slice(0, 2)) {
      const cf = fileById.get(c.fileId);
      if (cf) {
        ptrs.push({
          file_id: cf.file_id,
          original_name: cf.original_name,
          sha256: cf.sha256_hash,
          locator: c.locator,
          raw_excerpt: c.excerpt,
        });
      }
    }
    for (const tx of hiddenTxns.slice(0, 1)) {
      const bf = fileById.get(tx.fileId);
      if (bf) {
        ptrs.push({
          file_id: bf.file_id,
          original_name: bf.original_name,
          sha256: bf.sha256_hash,
          locator: tx.locator,
          raw_excerpt: tx.excerpt,
        });
      }
    }
    findings.push({
      finding_id: `FND-GAP-${waFile.file_id}-${a.ev.source_locator.replace("line:", "")}-${b.ev.source_locator.replace("line:", "")}`,
      category: "TIMELINE_GAP",
      is_alert: true,
      confidence: "MEDIUM",
      uncertainty_reason: "Chat gap may reflect deleted messages or off-app voice coordination; requires review.",
      summary: `${gapHours.toFixed(1)}-hour WhatsApp silence (${a.ev.source_locator} to ${b.ev.source_locator}) spans ${hiddenCalls.length} voice CDR call(s) and ${hiddenTxns.length} high-value bank transfer(s).`,
      evidence_pointers: ptrs,
      metadata: { gap_hours: Number(gapHours.toFixed(2)), hidden_cdr_count: hiddenCalls.length },
    });
  }

  // Pass 4: Deterministic Cross-Evidence Linkers (Shared Contact, Shared IMEI, Co-located Tower, Call->Txn, Fuzzy Amount)
  for (const ev of events) {
    const ef = fileById.get(ev.file_id);
    if (!ef) continue;
    indexPhoneForCorrelation(ev.actor_from, ef, ev.source_locator, ev.raw_excerpt);
    indexPhoneForCorrelation(ev.actor_to, ef, ev.source_locator, ev.raw_excerpt);
  }
  let sharedContactCount = 0;
  for (const [normPhone, fm] of fullPhoneIndex) {
    if (fm.size < 2 || sharedContactCount >= 12) continue;
    sharedContactCount += 1;
    const entries = Array.from(fm.values()).slice(0, 4);
    findings.push({
      finding_id: `FND-LINK-PHONE-${normPhone}`,
      category: "SHARED_CONTACT_LINK",
      is_alert: true,
      confidence: "MEDIUM",
      uncertainty_reason: "Same normalized 10-digit number appears across multiple files; confirm ownership via SDR/KYC.",
      summary: `Contact ${normPhone} links ${fm.size} files: ${entries.map((e) => e.ef.original_name).join(" ↔ ")}.`,
      evidence_pointers: entries.map((e) => ({
        file_id: e.ef.file_id,
        original_name: e.ef.original_name,
        sha256: e.ef.sha256_hash,
        locator: e.locator,
        raw_excerpt: e.excerpt,
      })),
      metadata: { normalized_phone: normPhone, file_count: fm.size },
    });
  }

  let sharedImeiCount = 0;
  for (const [imei, hits] of imeiToFiles) {
    const distinctFiles = new Set(hits.map((h) => h.fileId));
    const distinctTargets = new Set(hits.map((h) => h.target));
    if ((distinctFiles.size < 2 && distinctTargets.size < 2) || sharedImeiCount >= 8) continue;
    sharedImeiCount += 1;
    const sample = hits.slice(0, 4);
    findings.push({
      finding_id: `FND-LINK-IMEI-${imei}`,
      category: "SHARED_IMEI_LINK",
      is_alert: true,
      confidence: "HIGH",
      uncertainty_reason: "Shared IMEI across SIMs/targets is a strong handset-link lead; corroborate with SDR/KYC.",
      summary: `IMEI ${imei} connects ${distinctTargets.size} target number(s) across ${distinctFiles.size} file(s).`,
      evidence_pointers: sample.map((h) => ({
        file_id: h.fileId,
        original_name: h.fileName,
        sha256: h.sha256,
        locator: h.locator,
        raw_excerpt: h.excerpt,
      })),
      metadata: { imei, target_count: distinctTargets.size, file_count: distinctFiles.size },
    });
  }

  const towerByCell = new Map<string, typeof towerHits>();
  for (const th of towerHits) {
    const list = towerByCell.get(th.tower) ?? [];
    list.push(th);
    towerByCell.set(th.tower, list);
  }
  let coLocCount = 0;
  for (const [towerId, hits] of towerByCell) {
    if (coLocCount >= 6) break;
    if (new Set(hits.map((h) => h.target)).size < 2) continue;
    hits.sort((a, b) => a.ms - b.ms);
    for (let i = 0; i < hits.length - 1 && coLocCount < 6; i++) {
      const a = hits[i];
      const b = hits[i + 1];
      if (a.target === b.target) continue;
      const diffMin = Math.abs(b.ms - a.ms) / 60_000;
      if (diffMin <= 60) {
        coLocCount += 1;
        const usedAssumedIst = a.assumedIst || b.assumedIst;
        findings.push({
          finding_id: `FND-LINK-TOWER-${towerId.replace(/\W+/g, "_")}-${i}`,
          category: "CO_LOCATED_TOWER_LINK",
          is_alert: true,
          confidence: "MEDIUM",
          uncertainty_reason: `Same cell tower sector within 60 min does not prove exact physical proximity (sector covers ~1–5 km).${usedAssumedIst ? " Note: Assumed IST (+05:30) where operator timezone offset was omitted — verify against TSP header." : ""}`,
          summary: `Targets ${a.target} and ${b.target} hit tower ${towerId} within ${Math.round(diffMin)} min${usedAssumedIst ? " (assumed IST)" : ""}.`,
          evidence_pointers: [
            { file_id: a.fileId, original_name: a.fileName, sha256: a.sha256, locator: a.locator, raw_excerpt: a.excerpt },
            { file_id: b.fileId, original_name: b.fileName, sha256: b.sha256, locator: b.locator, raw_excerpt: b.excerpt },
          ],
          metadata: { tower_id: towerId, delta_min: Math.round(diffMin), targets: [a.target, b.target], assumed_ist: usedAssumedIst },
        });
        break;
      }
    }
  }

  let callTxnCount = 0;
  for (const tx of allBankDated) {
    if (callTxnCount >= 8) break;
    const matchCall = allCdrDated.find((c) => c.ms <= tx.ms && tx.ms - c.ms <= 30 * 60_000);
    if (!matchCall) continue;
    const bf = fileById.get(tx.fileId);
    const cf = fileById.get(matchCall.fileId);
    if (!bf || !cf) continue;
    callTxnCount += 1;
    const minsBefore = Math.round((tx.ms - matchCall.ms) / 60_000);
    const amt = Math.abs(tx.amountInr);
    const usedAssumedIst = matchCall.assumedIst || tx.assumedIst;
    findings.push({
      finding_id: `FND-LINK-CALLTXN-${tx.eventId}`,
      category: "CALL_BEFORE_TXN_LINK",
      is_alert: true,
      confidence: "MEDIUM",
      uncertainty_reason: `Temporal proximity (call before transfer) is an investigative lead — confirm conversation content and beneficiary.${usedAssumedIst ? " Note: Assumed IST (+05:30) where operator/bank timezone offset was omitted." : ""}`,
      summary: `Call (${matchCall.actorFrom} → ${matchCall.actorTo}) occurred ${minsBefore} min before INR ${amt.toLocaleString("en-IN")} transaction${usedAssumedIst ? " (assumed IST)" : ""}.`,
      evidence_pointers: [
        { file_id: cf.file_id, original_name: cf.original_name, sha256: cf.sha256_hash, locator: matchCall.locator, raw_excerpt: matchCall.excerpt },
        { file_id: bf.file_id, original_name: bf.original_name, sha256: bf.sha256_hash, locator: tx.locator, raw_excerpt: tx.excerpt },
      ],
      metadata: { minutes_before: minsBefore, amount_inr: amt, utr_ref: tx.utrRef, assumed_ist: usedAssumedIst },
    });
  }

  const nonBankAmountDated = events
    .filter((e) => e.source_type !== "BANK_CSV" && !e.utr_ref && (e.amount_inr ?? 0) >= 500 && e.ts_utc && Number.isFinite(Date.parse(e.ts_utc)))
    .map((e) => ({ ev: e, ms: Date.parse(e.ts_utc!) }));
  let fuzzyCount = 0;
  for (const nb of nonBankAmountDated) {
    if (fuzzyCount >= 6) break;
    const amt = Math.abs(nb.ev.amount_inr ?? 0);
    const hit = allBankDated.find(
      (tx) => Math.abs(Math.abs(tx.amountInr) - amt) <= 1 && Math.abs(tx.ms - nb.ms) <= 48 * 3_600_000
    );
    if (!hit) continue;
    const nf = fileById.get(nb.ev.file_id);
    const bf = fileById.get(hit.fileId);
    if (!nf || !bf) continue;
    fuzzyCount += 1;
    findings.push({
      finding_id: `FND-LINK-AMT-${nb.ev.event_id}`,
      category: "POSSIBLE_AMOUNT_MATCH",
      is_alert: false,
      confidence: "UNCERTAIN",
      uncertainty_reason: "Fuzzy amount/date match without an exact UTR — verify manually before citing.",
      summary: `Amount INR ${amt.toLocaleString("en-IN")} in ${nf.original_name} matches bank row in ${bf.original_name} within 48h (no exact UTR).`,
      evidence_pointers: [
        { file_id: nf.file_id, original_name: nf.original_name, sha256: nf.sha256_hash, locator: nb.ev.source_locator, raw_excerpt: nb.ev.raw_excerpt },
        { file_id: bf.file_id, original_name: bf.original_name, sha256: bf.sha256_hash, locator: hit.locator, raw_excerpt: hit.excerpt },
      ],
      metadata: { amount_inr: amt, utr_ref: hit.utrRef },
    });
  }

  // Pass 4E: Witness / Subject Statement (.txt) vs. CDR Deterministic Cross-Examiner
  if (allCdrDated.length > 0) {
    const MONTHS: Record<string, number> = {
      jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
      apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
      aug: 8, august: 8, sep: 9, sept: 9, september: 9,
      oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
    };
    const toIstParts = (ms: number) => {
      const d = new Date(ms + 5.5 * 3_600_000);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      const hh = String(d.getUTCHours()).padStart(2, "0");
      const mm = String(d.getUTCMinutes()).padStart(2, "0");
      const ss = String(d.getUTCSeconds()).padStart(2, "0");
      return { dateStr: `${y}-${m}-${day}`, timeStr: `${hh}:${mm}:${ss}` };
    };

    // Deduplicate CDR records across OriginalSheet / Corrected by (dateStr + timeStr + peer)
    const seenCdrKey = new Set<string>();
    const dedupCdr: Array<typeof allCdrDated[number] & { dateStr: string; timeStr: string; peer10: string }> = [];
    for (const c of allCdrDated) {
      const { dateStr, timeStr } = toIstParts(c.ms);
      const pTo = normalizePhone(c.actorTo) || c.actorTo;
      const pFrom = normalizePhone(c.actorFrom) || c.actorFrom;
      const key = `${dateStr}|${timeStr}|${pFrom}|${pTo}`;
      if (seenCdrKey.has(key)) continue;
      seenCdrKey.add(key);
      dedupCdr.push({ ...c, dateStr, timeStr, peer10: pTo });
    }

    if (dedupCdr.length > 0) {
      dedupCdr.sort((a, b) => a.ms - b.ms);
      const minDateStr = dedupCdr[0].dateStr;
      const maxDateStr = dedupCdr[dedupCdr.length - 1].dateStr;

      const byPhone = new Map<string, typeof dedupCdr>();
      const byDate = new Map<string, typeof dedupCdr>();
      for (const c of dedupCdr) {
        for (const num of [normalizePhone(c.actorTo), normalizePhone(c.actorFrom)]) {
          if (!num) continue;
          const arr = byPhone.get(num) ?? [];
          arr.push(c);
          byPhone.set(num, arr);
        }
        const dArr = byDate.get(c.dateStr) ?? [];
        dArr.push(c);
        byDate.set(c.dateStr, dArr);
      }

      const imeiFindings = findings.filter((f) => f.finding_id.includes("IMEI") || (typeof f.summary === "string" && f.summary.includes("unique IMEI")));

      for (const prep of prepared) {
        if (!prep.ef.original_name.toLowerCase().endsWith(".txt")) continue;
        const rawText = decodeTextSmart(prep.input.bytes);
        const lines = rawText.split(/\r?\n/);
        // Detect numbered witness/subject statements (e.g. "1. ...", "4. I do not know...")
        const claims: Array<{ num: number; lineNo: number; text: string }> = [];
        lines.forEach((ln, idx) => {
          const m = ln.trim().match(/^(\d{1,2})\.\s+(.{12,})$/);
          if (m) claims.push({ num: Number(m[1]), lineNo: idx + 1, text: m[2].trim() });
        });
        if (claims.length < 2) continue;

        let contraCount = 0;
        let corrobCount = 0;
        let scopeCount = 0;

        for (const cl of claims) {
          const low = cl.text.toLowerCase();
          const phones = [...new Set((cl.text.match(/\b[6-9]\d{9}\b/g) ?? []))];

          // 1. Denied or minimized contact against a specific 10-digit number
          const deniesContact = /\b(never spoken|never contacted|do not know|don't know|hardly know|at most|no contact)\b/i.test(low);
          const mentionsOtt = /\b(whatsapp|telegram|instagram|signal)\b/i.test(low);
          if (phones.length > 0 && deniesContact) {
            for (const ph of phones) {
              const hits = byPhone.get(ph) ?? [];
              const firstHit = hits[0];
              const cf = firstHit ? fileById.get(firstHit.fileId) : undefined;
              if (mentionsOtt) {
                scopeCount += 1;
                findings.push({
                  finding_id: `FND-STMT-SCOPE-${prep.ef.file_id}-C${cl.num}-${ph}`,
                  category: "BENIGN_REENCODE_WARNING",
                  is_alert: hits.length > 0,
                  confidence: "INCONCLUSIVE",
                  uncertainty_reason:
                    "Telecom voice/SMS CDRs do NOT log WhatsApp chats or OTT calls — verifying WhatsApp denial requires device extraction or IPDR under BNSS s. 94.",
                  summary: `Statement Claim #${cl.num} (${prep.ef.original_name}): WhatsApp denial for ${ph} cannot be proven from CDR alone${hits.length > 0 ? ` — however, CDR records ${hits.length} direct cellular call(s) with ${ph} (${hits[0].dateStr} → ${hits[hits.length - 1].dateStr})` : ""}.`,
                  evidence_pointers: [
                    { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
                    ...(firstHit && cf ? [{ file_id: cf.file_id, original_name: cf.original_name, sha256: cf.sha256_hash, locator: firstHit.locator, raw_excerpt: firstHit.excerpt }] : []),
                  ],
                  metadata: { claim_num: cl.num, phone: ph, cdr_call_count: hits.length, ott_scope_limit: true },
                });
              } else if (hits.length > 0) {
                const capMatch = low.match(/\b(ten|10|five|5|two|2|three|3)\s+times\b/);
                const capVal = capMatch ? (capMatch[1] === "ten" ? 10 : capMatch[1] === "five" ? 5 : capMatch[1] === "three" ? 3 : capMatch[1] === "two" ? 2 : Number(capMatch[1])) : 0;
                if (hits.length > capVal) {
                  contraCount += 1;
                  findings.push({
                    finding_id: `FND-STMT-CONTRA-${prep.ef.file_id}-C${cl.num}-${ph}`,
                    category: "CONTRADICTION",
                    is_alert: true,
                    confidence: "HIGH",
                    summary: `Statement Contradiction (Claim #${cl.num}): Subject claims "${cl.text.slice(0, 95)}" — CDR records ${hits.length} call/SMS record(s) with ${ph} (${hits[0].dateStr} → ${hits[hits.length - 1].dateStr}).`,
                    evidence_pointers: [
                      { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
                      ...(firstHit && cf ? [{ file_id: cf.file_id, original_name: cf.original_name, sha256: cf.sha256_hash, locator: firstHit.locator, raw_excerpt: `${hits.length} CDR hits with ${ph}. First: ${firstHit.excerpt}` }] : []),
                    ],
                    metadata: { claim_num: cl.num, phone: ph, cdr_call_count: hits.length, claimed_max: capVal },
                  });
                }
              }
            }
            continue;
          }

          // 2. Switched-off / no-calls after time on a specific date (e.g. "On 21 March 2024 I switched off my phone at 9 pm")
          const dateMatch = cl.text.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20\d{2})\b/i);
          const switchedOff = /\b(switched off|did not speak|no calls|phone off)\b/i.test(low);
          if (dateMatch && switchedOff) {
            const dNum = String(Number(dateMatch[1])).padStart(2, "0");
            const mNum = String(MONTHS[dateMatch[2].toLowerCase()] ?? 1).padStart(2, "0");
            const targetDate = `${dateMatch[3]}-${mNum}-${dNum}`;
            const timeMatch = low.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
            let cutoff = "00:00:00";
            if (timeMatch) {
              let hh = Number(timeMatch[1]);
              const mm = Number(timeMatch[2] || "0");
              if (timeMatch[3] === "pm" && hh < 12) hh += 12;
              if (timeMatch[3] === "am" && hh === 12) hh = 0;
              cutoff = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00`;
            }
            const dayHits = (byDate.get(targetDate) ?? []).filter((c) => c.timeStr >= cutoff);
            if (dayHits.length > 0) {
              contraCount += 1;
              const cf = fileById.get(dayHits[0].fileId);
              const sampleTimes = dayHits.slice(0, 4).map((h) => `${h.timeStr} (${h.peer10})`).join(", ");
              findings.push({
                finding_id: `FND-STMT-CONTRA-${prep.ef.file_id}-C${cl.num}-OFF`,
                category: "CONTRADICTION",
                is_alert: true,
                confidence: "HIGH",
                summary: `Statement Contradiction (Claim #${cl.num}): Subject claims phone was off / silent on ${targetDate} after ${cutoff.slice(0, 5)} IST — CDR logs ${dayHits.length} active call(s): ${sampleTimes}.`,
                evidence_pointers: [
                  { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
                  ...(cf ? [{ file_id: cf.file_id, original_name: cf.original_name, sha256: cf.sha256_hash, locator: dayHits[0].locator, raw_excerpt: dayHits[0].excerpt }] : []),
                ],
                metadata: { claim_num: cl.num, date: targetDate, cutoff_ist: cutoff, active_calls_after_cutoff: dayHits.length },
              });
            }
            continue;
          }

          // 3. Out-of-coverage month/year claim (e.g. "In August 2023 ... made no calls")
          const monthOnly = cl.text.match(/\bIn\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20\d{2})\b/i);
          if (monthOnly) {
            const mNum = String(MONTHS[monthOnly[1].toLowerCase()] ?? 1).padStart(2, "0");
            const monthEnd = `${monthOnly[2]}-${mNum}-31`;
            const monthStart = `${monthOnly[2]}-${mNum}-01`;
            if (monthEnd < minDateStr || monthStart > maxDateStr) {
              scopeCount += 1;
              findings.push({
                finding_id: `FND-STMT-OOC-${prep.ef.file_id}-C${cl.num}`,
                category: "BENIGN_REENCODE_WARNING",
                is_alert: false,
                confidence: "INCONCLUSIVE",
                uncertainty_reason: `Claimed period (${monthOnly[1]} ${monthOnly[2]}) lies outside the vaulted CDR window (${minDateStr} → ${maxDateStr}). Absence of rows does NOT prove no calls occurred.`,
                summary: `Statement Claim #${cl.num} (${monthOnly[1]} ${monthOnly[2]}): Outside CDR coverage (${minDateStr} → ${maxDateStr}) — request extended CDR period under BNSS s. 94.`,
                evidence_pointers: [
                  { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
                ],
                metadata: { claim_num: cl.num, cdr_min_date: minDateStr, cdr_max_date: maxDateStr },
              });
            }
            continue;
          }

          // 4. Shared handset / family member claim (The Other Side)
          if (/\b(family|other members|someone else)\b/i.test(low) && /\b(used my phone|shared|handset)\b/i.test(low)) {
            scopeCount += 1;
            findings.push({
              finding_id: `FND-STMT-OTHER-${prep.ef.file_id}-C${cl.num}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "INCONCLUSIVE",
              uncertainty_reason: "Telecom CDRs prove only SIM/IMEI activity, never who physically held the phone. Corroborate via device biometrics, CCTV, or voice/ENF evidence.",
              summary: `Statement Claim #${cl.num} (Shared Handset Defense): CDR alone cannot prove physical user attribution — document competing hypothesis ("The Other Side").`,
              evidence_pointers: [
                { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
              ],
              metadata: { claim_num: cl.num, competing_hypothesis: "shared_handset" },
            });
            continue;
          }

          // 5. Phone / SIM change corroboration
          if (/\b(changed my phone|changed.*sim|new phone)\b/i.test(low) && imeiFindings.length > 0) {
            corrobCount += 1;
            findings.push({
              finding_id: `FND-STMT-CORROB-${prep.ef.file_id}-C${cl.num}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "HIGH",
              uncertainty_reason: "Statement aligns with observed CDR IMEI/IMSI transition; verify handset purchase/CAF under BNSS s. 94.",
              summary: `Statement Corroborated (Claim #${cl.num}): Subject's phone/SIM switch aligns with the multi-IMEI / multi-IMSI transition detected in the CDR.`,
              evidence_pointers: [
                { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `line:${cl.lineNo}`, raw_excerpt: `Claim #${cl.num}: ${cl.text}` },
                ...imeiFindings[0].evidence_pointers.slice(0, 1),
              ],
              metadata: { claim_num: cl.num, corroborated: true },
            });
          }
        }

        if (contraCount > 0 || corrobCount > 0 || scopeCount > 0) {
          findings.push({
            finding_id: `FND-STMT-SUMMARY-${prep.ef.file_id}`,
            category: contraCount > 0 ? "CONTRADICTION" : "BENIGN_REENCODE_WARNING",
            is_alert: contraCount > 0,
            confidence: contraCount > 0 ? "HIGH" : "MEDIUM",
            summary: `Statement vs. CDR Cross-Examination (${prep.ef.original_name}): ${claims.length} numbered claims checked against ${dedupCdr.length.toLocaleString("en-IN")} CDR records (${minDateStr} → ${maxDateStr}) — ${contraCount} direct contradiction(s), ${corrobCount} corroborated, ${scopeCount} outside-CDR / competing-hypothesis boundary note(s).`,
            evidence_pointers: [
              { file_id: prep.ef.file_id, original_name: prep.ef.original_name, sha256: prep.ef.sha256_hash, locator: `lines:1-${lines.length}`, raw_excerpt: `Contradictions=${contraCount} | Corroborated=${corrobCount} | Scope/OtherSide=${scopeCount}` },
            ],
            metadata: { total_claims: claims.length, contradictions: contraCount, corroborated: corrobCount, scope_notes: scopeCount },
          });
        }
      }
    }
  }

  // Stamp parent ZIP custody provenance onto any findings owned by unpacked archive members
  const parentZipByFileId = new Map(
    prepared.filter((p) => p.parentZip).map((p) => [p.ef.file_id, p.parentZip!])
  );
  if (parentZipByFileId.size > 0) {
    for (const fnd of findings) {
      const firstId = fnd.evidence_pointers[0]?.file_id;
      const pz = firstId ? parentZipByFileId.get(firstId) : undefined;
      if (pz && !fnd.metadata.parent_zip_sha256) {
        fnd.metadata.parent_zip_file_id = pz.fileId;
        fnd.metadata.parent_zip_name = pz.name;
        fnd.metadata.parent_zip_sha256 = pz.sha256;
      }
    }
  }

  return {
    files,
    events,
    findings,
    enfTracesByFileId,
    videoReportsByFileId,
    ...(Object.keys(expandedBytesByFileId).length > 0 ? { expandedBytesByFileId } : {}),
  };
}
