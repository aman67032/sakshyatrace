/**
 * Spreadsheet, telecom, and Indian-format normalization helpers.
 * Pure TypeScript, zero external dependencies, 100% client-side.
 */

/** Detect UTF-8 BOM / UTF-16LE / UTF-16BE and decode bytes safely. */
export function decodeTextSmart(bytes: Uint8Array, maxBytes?: number): string {
  const slice = maxBytes && bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
  if (slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe) {
    try {
      return new TextDecoder("utf-16le", { fatal: false }).decode(slice.subarray(2));
    } catch {
      // fall through to utf-8
    }
  }
  if (slice.length >= 2 && slice[0] === 0xfe && slice[1] === 0xff) {
    try {
      return new TextDecoder("utf-16be", { fatal: false }).decode(slice.subarray(2));
    } catch {
      // fall through to utf-8
    }
  }
  let text = new TextDecoder("utf-8", { fatal: false }).decode(slice);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

/** Auto-detect CSV/TSV/semicolon/pipe delimiter from the first few non-empty lines. */
export function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 20);
  if (lines.length === 0) return ",";

  const candidates = [",", "\t", ";", "|"];
  let best = ",";
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = lines.map((ln) => {
      let c = 0;
      let inQ = false;
      for (let i = 0; i < ln.length; i++) {
        const ch = ln[i];
        if (ch === '"') inQ = !inQ;
        else if (ch === delim && !inQ) c++;
      }
      return c;
    });
    const maxC = Math.max(...counts, 0);
    if (maxC === 0) continue;
    const active = counts.filter((c) => c === maxC).length;
    const score = maxC * 10 + active * 3;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/** Detect trailing summary/footer rows such as "Total", "Grand Total", "End of Report". */
export function isFooterOrTotalRow(cols: string[]): boolean {
  const nonEmpty = cols.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const first = nonEmpty[0].toLowerCase();
  if (/^(grand\s+total|sub\s*total|total|end\s+of\s+report|generated\s+on|disclaimer|note\s*:)/i.test(first)) {
    return true;
  }
  return false;
}

/** Convert numeric Excel serial dates (e.g. 45175.39836) into ISO-like "YYYY-MM-DD HH:MM:SS". */
export function maybeDecodeExcelSerialDate(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d{5}(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const serial = Number(trimmed);
  if (!Number.isFinite(serial) || serial < 25569 || serial > 73050) return trimmed;
  // Excel epoch 1899-12-30 UTC
  const utcMs = Math.round((serial - 25569) * 86_400_000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return trimmed;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/**
 * Normalize Indian phone numbers to canonical 10-digit string for cross-file linking.
 * Returns null for alphanumeric sender IDs (e.g. "AD-Airtel", "AIRMCA") or short codes.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) return null;
  if (digits.length === 10) return /^[6-9]/.test(digits) ? digits : digits;
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("091")) return digits.slice(3);
  return digits.slice(-10);
}

/**
 * Extract contextual 12-digit numeric UPI RRN / banking ref numbers.
 * Only call on bank/UPI/reference text — NOT arbitrary CDR phone columns.
 */
const RRN_12_RE = /\b(\d{12})\b/g;
export function extractNumericRrn(text: string): string | null {
  if (!text) return null;
  if (!/(upi|imps|neft|rtgs|rrn|ref|utr|txn|pay|transfer|debited|credited)/i.test(text)) {
    return null;
  }
  const matches = text.matchAll(RRN_12_RE);
  for (const m of matches) {
    const candidate = m[1];
    // Skip obvious 91-prefixed 10-digit Indian mobile numbers
    if (candidate.startsWith("91") && /^[6-9]/.test(candidate.slice(2))) continue;
    return candidate;
  }
  return null;
}

/**
 * Parse common Indian telecom/bank timestamps to UTC ISO string.
 * Supports: DD-MM-YYYY HH:MM:SS, DD/MM/YYYY HH:MM:SS, YYYY-MM-DD HH:MM:SS, optional AM/PM,
 * and optional explicit timezone offset (+05:30 / Z). When missing, defaults to IST (+05:30).
 */
export function parseIndianTimestampToUtc(
  raw: string,
  explicitTz?: string
): { isoUtc: string | null; assumedIst: boolean } {
  const cleaned = maybeDecodeExcelSerialDate(raw).replace(/\s+/g, " ").trim();
  if (!cleaned) return { isoUtc: null, assumedIst: false };

  // Explicit ISO with timezone
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(cleaned)) {
    const ms = Date.parse(cleaned);
    return { isoUtc: Number.isFinite(ms) ? new Date(ms).toISOString() : null, assumedIst: false };
  }
  if (explicitTz && /(Z|[+-]\d{2}:?\d{2})$/i.test(explicitTz.trim())) {
    const ms = Date.parse(`${cleaned.replace(" ", "T")}${explicitTz.trim()}`);
    return { isoUtc: Number.isFinite(ms) ? new Date(ms).toISOString() : null, assumedIst: false };
  }

  let yr = 0;
  let mo = 0;
  let dy = 0;
  let hr = 0;
  let mn = 0;
  let sc = 0;
  let ampm = "";

  // YYYY-MM-DD [HH:MM[:SS]] [AM|PM]
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i.exec(cleaned);
  if (m) {
    yr = Number(m[1]);
    mo = Number(m[2]);
    dy = Number(m[3]);
    hr = Number(m[4] ?? 0);
    mn = Number(m[5] ?? 0);
    sc = Number(m[6] ?? 0);
    ampm = (m[7] ?? "").toLowerCase();
  } else {
    // DD-MM-YYYY or DD/MM/YY [HH:MM[:SS]] [AM|PM]
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i.exec(cleaned);
    if (!m) {
      const ms = Date.parse(cleaned);
      if (Number.isFinite(ms)) {
        return { isoUtc: new Date(ms).toISOString(), assumedIst: true };
      }
      return { isoUtc: null, assumedIst: false };
    }
    dy = Number(m[1]);
    mo = Number(m[2]);
    yr = Number(m[3]);
    if (yr < 100) yr += 2000;
    hr = Number(m[4] ?? 0);
    mn = Number(m[5] ?? 0);
    sc = Number(m[6] ?? 0);
    ampm = (m[7] ?? "").toLowerCase();
    // Handle US MM/DD/YYYY when second token > 12
    if (mo > 12 && dy <= 12) {
      const tmp = dy;
      dy = mo;
      mo = tmp;
    }
  }

  if (mo < 1 || mo > 12 || dy < 1 || dy > 31) return { isoUtc: null, assumedIst: false };
  if (ampm === "pm" && hr < 12) hr += 12;
  if (ampm === "am" && hr === 12) hr = 0;

  const istUtcMs = Date.UTC(yr, mo - 1, dy, hr, mn, sc) - 5.5 * 3_600_000;
  if (Number.isNaN(istUtcMs)) return { isoUtc: null, assumedIst: false };
  return { isoUtc: new Date(istUtcMs).toISOString(), assumedIst: true };
}

/** Max raw TimelineEvent rows emitted per large spreadsheet sheet to keep UI fast. */
export const MAX_EVENTS_PER_LARGE_SHEET = 2000;
