/**
 * Safe client-side SVG forensic analyzer (pure TypeScript, 0 dependencies).
 * Never renders untrusted SVG inline — inspects raw XML text only.
 */

export interface SvgForensicReport {
  isSvg: boolean;
  extractedText: string;
  editorSignatures: string[];
  activeContentAlerts: string[];
  hiddenTextAlerts: string[];
  embeddedRasterCount: number;
  width: string | null;
  height: string | null;
}

const EDITOR_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Adobe Illustrator", regex: /adobe\s*illustrator/i },
  { label: "Inkscape", regex: /inkscape/i },
  { label: "Figma", regex: /\bfigma\b/i },
  { label: "Canva", regex: /\bcanva\b/i },
  { label: "CorelDRAW", regex: /corel\s*draw/i },
  { label: "Sketch", regex: /sketchapp|generator:\s*sketch/i },
  { label: "Affinity Designer", regex: /affinity/i },
];

const ACTIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "EMBEDDED_SCRIPT_TAG", regex: /<script\b/i },
  { label: "INLINE_EVENT_HANDLER", regex: /\bon(?:load|error|click|mouseover|focus|animationstart)\s*=/i },
  { label: "JAVASCRIPT_URI", regex: /javascript\s*:/i },
  { label: "FOREIGN_OBJECT_HTML", regex: /<foreignObject\b/i },
  { label: "EXTERNAL_XLINK_REF", regex: /(?:xlink:href|href)\s*=\s*["']https?:\/\//i },
];

const HIDDEN_TEXT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "ZERO_OPACITY_TEXT", regex: /<(?:text|tspan|g)\b[^>]*\bopacity\s*=\s*["']0(?:\.0+)?["']/i },
  { label: "CSS_DISPLAY_NONE_OR_HIDDEN", regex: /<(?:text|tspan|g)\b[^>]*\b(?:display\s*:\s*none|visibility\s*:\s*hidden)/i },
  { label: "ZERO_FONT_SIZE", regex: /<(?:text|tspan)\b[^>]*\bfont-size\s*=\s*["']0(?:px|pt|em|rem)?["']/i },
  { label: "WHITE_FILL_TEXT", regex: /<(?:text|tspan)\b[^>]*\bfill\s*=\s*["'](?:#fff|#ffffff|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))["']/i },
];

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function looksLikeSvg(fileName: string, rawTextHead: string): boolean {
  if (fileName.toLowerCase().endsWith(".svg")) return true;
  return /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!DOCTYPE\s+svg[^>]*>\s*)?<svg\b/i.test(rawTextHead);
}

export function inspectSvgContent(rawSvg: string): SvgForensicReport {
  const isSvg = /<svg\b/i.test(rawSvg);
  const editorSignatures = EDITOR_PATTERNS.filter((p) => p.regex.test(rawSvg)).map((p) => p.label);
  const activeContentAlerts = ACTIVE_PATTERNS.filter((p) => p.regex.test(rawSvg)).map((p) => p.label);
  const hiddenTextAlerts = HIDDEN_TEXT_PATTERNS.filter((p) => p.regex.test(rawSvg)).map((p) => p.label);

  const embeddedRasterMatches = rawSvg.match(/data:image\/[a-z0-9.+-]+;base64,/gi);
  const embeddedRasterCount = embeddedRasterMatches ? embeddedRasterMatches.length : 0;

  // Extract visible text from <text> / <tspan> / <title> / <desc>
  const textParts: string[] = [];
  for (const m of rawSvg.matchAll(/<(?:text|tspan|title|desc)\b[^>]*>([\s\S]*?)<\/(?:text|tspan|title|desc)>/gi)) {
    const stripped = decodeXmlEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (stripped) textParts.push(stripped);
  }
  const extractedText = textParts.join(" ").trim();

  const wMatch = /<svg\b[^>]*\bwidth\s*=\s*["']([^"']+)["']/i.exec(rawSvg);
  const hMatch = /<svg\b[^>]*\bheight\s*=\s*["']([^"']+)["']/i.exec(rawSvg);

  return {
    isSvg,
    extractedText,
    editorSignatures,
    activeContentAlerts,
    hiddenTextAlerts,
    embeddedRasterCount,
    width: wMatch ? wMatch[1] : null,
    height: hMatch ? hMatch[1] : null,
  };
}
