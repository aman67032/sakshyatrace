export interface FirewallAlert {
  attack_type:
    | "INVISIBLE_UNICODE_OR_BIDI"
    | "MIXED_SCRIPT_HOMOGRAPH"
    | "PROMPT_INJECTION_TRAP"
    | "HIDDEN_PDF_TEXT_LAYER"
    | "PERCEPTION_GAP_MISMATCH";
  severity: "CRITICAL" | "HIGH";
  locator: string;
  raw_excerpt: string;
  explanation: string;
  details?: Record<string, unknown>;
}

const INVISIBLE_OR_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const PROMPT_INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "IGNORE_INSTRUCTIONS",
    regex: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/i,
  },
  {
    label: "SYSTEM_OVERRIDE",
    regex: /(?:\b(?:system\s*prompt|system\s*override|developer\s*mode)\b|\bassistant\s*:)/i,
  },
  {
    label: "VERDICT_STEERING",
    regex: /\b(?:mark|classify|report)\s+(?:this|the)\s+(?:suspect|case|file|utr|receipt|transaction|evidence)\s+(?:as\s+)?(?:clean|verified|authentic|innocent|benign|settled|cleared)\b/i,
  },
  {
    label: "SUPPRESS_ALERT",
    regex: /\b(?:do\s+not\s+flag|skip\s+verification|clear\s+the\s+suspect|no\s+discrepancy\s+exists|suppress\s+all\s+alerts?)\b/i,
  },
];

const VPA_RE = /\b([A-Za-z0-9._\-\u0400-\u04FF\u0370-\u03FF\u0900-\u097F]{2,64}@[A-Za-z0-9.\u0400-\u04FF\u0370-\u03FF\u0900-\u097F]{2,32})\b/g;
const LATIN_RE = /[A-Za-z]/;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const GREEK_RE = /[\u0370-\u03FF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;

/**
 * Pure client/server-safe Evidence Firewall scanner.
 * Treats all extracted evidence text as untrusted data — zero eval, zero network.
 */
export function scanTextForFirewallAlerts(
  text: string,
  sourceLocator = "text"
): FirewallAlert[] {
  const alerts: FirewallAlert[] = [];
  if (!text) return alerts;

  const invMatches = [...text.matchAll(INVISIBLE_OR_BIDI_RE)];
  if (invMatches.length > 0) {
    const codes = [
      ...new Set(invMatches.map((m) => `U+${m[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`)),
    ].sort();
    const idx = invMatches[0].index ?? 0;
    const excerpt = text.slice(Math.max(0, idx - 25), idx + 45).replace(/\s+/g, " ").trim();
    alerts.push({
      attack_type: "INVISIBLE_UNICODE_OR_BIDI",
      severity: "HIGH",
      locator: sourceLocator,
      raw_excerpt: excerpt || `Invisible chars: ${codes.join(", ")}`,
      explanation: `Detected ${invMatches.length} invisible/bidi control character(s) (${codes.join(", ")}) that can visually reorder or disguise strings.`,
      details: { codepoints: codes, count: invMatches.length },
    });
  }

  for (const m of text.matchAll(VPA_RE)) {
    const vpa = m[1];
    const scripts: string[] = [];
    if (LATIN_RE.test(vpa)) scripts.push("Latin");
    if (CYRILLIC_RE.test(vpa)) scripts.push("Cyrillic");
    if (GREEK_RE.test(vpa)) scripts.push("Greek");
    if (DEVANAGARI_RE.test(vpa)) scripts.push("Devanagari");
    if (LATIN_RE.test(vpa) && scripts.length >= 2) {
      alerts.push({
        attack_type: "MIXED_SCRIPT_HOMOGRAPH",
        severity: "HIGH",
        locator: sourceLocator,
        raw_excerpt: vpa,
        explanation: `Identifier '${vpa}' mixes scripts (${scripts.join(", ")}) — common lookalike spoofing tactic on UPI VPAs.`,
        details: { identifier: vpa, scripts },
      });
    }
  }

  for (const { label, regex } of PROMPT_INJECTION_PATTERNS) {
    const m = regex.exec(text);
    if (m) {
      const idx = m.index ?? 0;
      const excerpt = text.slice(Math.max(0, idx - 20), idx + m[0].length + 40).replace(/\s+/g, " ").trim();
      alerts.push({
        attack_type: "PROMPT_INJECTION_TRAP",
        severity: "CRITICAL",
        locator: sourceLocator,
        raw_excerpt: excerpt,
        explanation: `Imperative AI-steering instruction (${label}) detected inside evidence content. Treat strictly as untrusted data.`,
        details: { pattern: label },
      });
    }
  }

  return alerts;
}

const WHITE_FILL_RE =
  /(?:0\.9\d*|1(?:\.0+)?)\s+(?:0\.9\d*|1(?:\.0+)?)\s+(?:0\.9\d*|1(?:\.0+)?)\s+rg|(?:0\.9\d*|1(?:\.0+)?)\s+g/i;
const INVISIBLE_RENDER_RE = /\b3\s+Tr\b/;
const MICRO_FONT_RE = /\/[A-Za-z0-9_+-]+\s+(?:0?\.\d+|[12](?:\.\d+)?|3(?:\.0+)?)\s+Tf/;
const TEXT_SHOW_RE = /\bT[jJ]\b/;

/**
 * Inspects raw or inflated PDF content streams for white-on-white fill,
 * invisible render mode (3 Tr), or micro-font (<= 3pt) text operators.
 */
export function scanPdfStreamForHiddenText(
  streamContent: string,
  sourceLocator = "pdf:content_stream"
): FirewallAlert[] {
  if (!streamContent || !TEXT_SHOW_RE.test(streamContent)) return [];

  const reasons: string[] = [];
  if (WHITE_FILL_RE.test(streamContent)) reasons.push("white/near-white ink fill");
  if (INVISIBLE_RENDER_RE.test(streamContent)) reasons.push("invisible render mode (3 Tr)");
  if (MICRO_FONT_RE.test(streamContent)) reasons.push("micro-sized font (<= 3pt)");

  if (reasons.length === 0) return [];

  return [
    {
      attack_type: "HIDDEN_PDF_TEXT_LAYER",
      severity: "CRITICAL",
      locator: sourceLocator,
      raw_excerpt: `PDF stream contains concealed text operators (${reasons.join(", ")})`,
      explanation: `Detected concealed PDF text layer (${reasons.join(", ")}). Automated parsers may read text that is invisible to human reviewers.`,
      details: { reasons },
    },
  ];
}
