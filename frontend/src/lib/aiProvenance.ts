/**
 * Pure client-side C2PA / IPTC / Generative-AI provenance byte scanner.
 * Zero external dependencies, zero network calls.
 *
 * Inspects JPEG/PNG header & metadata bytes for explicit Content Credentials
 * (C2PA / JUMBF), IPTC DigitalSourceType AI tags, and known generator strings.
 *
 * Forensic boundary: Presence of an AI marker indicates AI involvement for
 * human review — never standalone proof of fraud. Absence does NOT prove an
 * image is authentic because screenshots and WhatsApp strip provenance headers.
 */

export interface AiProvenanceReport {
  detected: boolean;
  signals: string[];
  hasC2pa: boolean;
  hasIptcAiSource: boolean;
  generatorHits: string[];
  locator: string;
  excerpt: string;
}

const C2PA_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "C2PA Content Credentials", regex: /\bc2pa\b|urn:c2pa/i },
  { label: "JUMBF Manifest (c2ma)", regex: /\bc2ma\b|\bc2cs\b/ },
];

const IPTC_AI_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "IPTC trainedAlgorithmicMedia",
    regex: /trainedAlgorithmicMedia/i,
  },
  {
    label: "IPTC compositeWithTrainedAlgorithmicMedia",
    regex: /compositeWithTrainedAlgorithmicMedia/i,
  },
  {
    label: "IPTC digitalSourceType: algorithmicMedia",
    regex: /digitalSourceType[\s\S]{0,60}algorithmicMedia/i,
  },
];

const GENERATOR_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Made with Google AI", regex: /made\s+with\s+google\s+ai/i },
  { label: "Google Gemini / Imagen", regex: /\b(?:gemini|imagen)\b/i },
  { label: "Google SynthID", regex: /\bsynthid\b/i },
  { label: "Adobe Firefly", regex: /adobe\s+firefly/i },
  { label: "OpenAI / DALL-E", regex: /\b(?:dall[-_]?e|openai\s+image|chatgpt\s+image)\b/i },
  { label: "Midjourney", regex: /\bmidjourney\b/i },
  { label: "Stable Diffusion", regex: /stable\s+diffusion/i },
  { label: "ComfyUI / Automatic1111", regex: /\b(?:comfyui|automatic1111)\b/i },
];

function decodeWindowLatin1(bytes: Uint8Array, maxHead = 262_144, maxTail = 65_536): string {
  const decoder = new TextDecoder("latin1");
  if (bytes.length <= maxHead + maxTail) {
    return decoder.decode(bytes);
  }
  const head = decoder.decode(bytes.subarray(0, maxHead));
  const tail = decoder.decode(bytes.subarray(bytes.length - maxTail));
  return `${head}\n${tail}`;
}

function hasJpegApp11Jumb(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    // Stop scanning at Start of Scan (SOS)
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    if (marker === 0xeb) {
      // APP11 (JUMBF container used by C2PA)
      return true;
    }
    offset += 2 + segLen;
  }
  return false;
}

function hasPngCabxChunk(bytes: Uint8Array): boolean {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (bytes.length < 16 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    return false;
  }
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const len =
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
      0;
    const type =
      String.fromCharCode(bytes[offset + 4]) +
      String.fromCharCode(bytes[offset + 5]) +
      String.fromCharCode(bytes[offset + 6]) +
      String.fromCharCode(bytes[offset + 7]);
    if (type === "caBX") return true;
    if (type === "IEND") break;
    if (offset + 12 + len > bytes.length) break;
    offset += 12 + len;
  }
  return false;
}

export function detectAiProvenance(bytes: Uint8Array): AiProvenanceReport {
  const signals: string[] = [];
  const generatorHits: string[] = [];
  let hasC2pa = false;
  let hasIptcAiSource = false;

  const isJpegApp11 = hasJpegApp11Jumb(bytes);
  const isPngCabx = hasPngCabxChunk(bytes);
  if (isJpegApp11) {
    hasC2pa = true;
    signals.push("JPEG APP11 JUMBF (C2PA container)");
  }
  if (isPngCabx) {
    hasC2pa = true;
    signals.push("PNG caBX (C2PA container)");
  }

  const text = decodeWindowLatin1(bytes);

  for (const p of C2PA_PATTERNS) {
    if (p.regex.test(text)) {
      hasC2pa = true;
      if (!signals.includes(p.label)) signals.push(p.label);
    }
  }

  for (const p of IPTC_AI_PATTERNS) {
    if (p.regex.test(text)) {
      hasIptcAiSource = true;
      if (!signals.includes(p.label)) signals.push(p.label);
    }
  }

  for (const p of GENERATOR_PATTERNS) {
    if (p.regex.test(text)) {
      if (!generatorHits.includes(p.label)) generatorHits.push(p.label);
      if (!signals.includes(p.label)) signals.push(p.label);
    }
  }

  const detected = signals.length > 0;
  const locator = isJpegApp11
    ? "image:jpeg_app11_c2pa"
    : isPngCabx
      ? "image:png_cabx_c2pa"
      : "image:xmp_iptc_provenance";

  return {
    detected,
    signals,
    hasC2pa,
    hasIptcAiSource,
    generatorHits,
    locator,
    excerpt: detected
      ? `Signals=${signals.join(" | ")}`
      : "No C2PA / IPTC AI / generator markers detected",
  };
}
