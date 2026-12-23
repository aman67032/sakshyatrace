export interface WhisperDisclosure {
  disclosure_type: string;
  label: string;
  start_sec: number;
  end_sec: number;
  locator: string;
  digit_count: number;
  redacted_excerpt: string;
}

export interface WhisperIntentLead {
  start_sec: number;
  end_sec: number;
  locator: string;
  text: string;
  predicted_class: string;
  probability: number;
}

export interface WhisperScanReport {
  available: boolean;
  file_name?: string;
  model_size: string;
  detected_language?: string | null;
  duration_sec?: number;
  segments: Array<{ start_sec: number; end_sec: number; text: string }>;
  disclosures: WhisperDisclosure[];
  intent_leads: WhisperIntentLead[];
  forensic_guardrail?: string;
}

export function isSpeechMediaFile(name: string): boolean {
  return /\.(wav|mp3|m4a|ogg|flac|mp4|mov|webm)$/i.test(name);
}

export async function probeWhisperCapability(): Promise<{
  asrAvailable: boolean;
  apiBase: string;
}> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) return { asrAvailable: false, apiBase: "" };
    const json = (await res.json()) as {
      asr_available?: boolean;
      python_api_url?: string | null;
    };
    return {
      asrAvailable: json.asr_available === true,
      apiBase: json.python_api_url ?? "",
    };
  } catch {
    return { asrAvailable: false, apiBase: "" };
  }
}

export const MAX_WHISPER_BYTES = 24 * 1024 * 1024; // 24 MB safe ceiling below Vercel container body limit

export async function scanMediaWithWhisper(
  file: File,
  apiBase: string
): Promise<WhisperScanReport> {
  if (file.size > MAX_WHISPER_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `File is ${mb} MB — Whisper speech scan supports clips up to 24 MB. Local ENF & video checks still ran completely on your device.`
    );
  }
  const form = new FormData();
  form.append("file", file);
  const endpoint = apiBase ? `${apiBase}/api/audio/scan` : "/api/audio/scan";
  const res = await fetch(endpoint, { method: "POST", body: form });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return (await res.json()) as WhisperScanReport;
}
