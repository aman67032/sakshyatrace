"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, AudioLines, CheckCircle2, ShieldAlert, Upload } from "lucide-react";

interface AsrDisclosure {
  disclosure_type: string;
  label: string;
  start_sec: number;
  end_sec: number;
  locator: string;
  digit_count: number;
  redacted_excerpt: string;
}

interface AsrIntentLead {
  start_sec: number;
  end_sec: number;
  locator: string;
  text: string;
  predicted_class: string;
  probability: number;
}

interface AsrResponse {
  available: boolean;
  file_name?: string;
  model_size: string;
  detected_language?: string | null;
  duration_sec?: number;
  segments: Array<{ start_sec: number; end_sec: number; text: string }>;
  disclosures: AsrDisclosure[];
  intent_leads: AsrIntentLead[];
  forensic_guardrail?: string;
}

/**
 * Capability-gated offline faster-whisper ('base') panel for Local Python FSL mode.
 * Stays completely hidden on Vercel serverless where `/api/health` does not report
 * `asr_available: true` (0 errors, 0 404s, 0 impact on deployed frontend).
 */
export function LocalWhisperPanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [asrAvailable, setAsrAvailable] = useState(false);
  const [apiBase, setApiBase] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AsrResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { asr_available?: boolean; python_api_url?: string | null } | null) => {
        if (active && json?.asr_available === true) {
          setAsrAvailable(true);
          if (json.python_api_url) setApiBase(json.python_api_url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!asrAvailable) return null;

  const handleScan = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const endpoint = apiBase ? `${apiBase}/api/audio/scan` : "/api/audio/scan";
      const res = await fetch(endpoint, { method: "POST", body: form });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as AsrResponse;
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Offline speech scan failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-line-strong bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <AudioLines className="h-4 w-4 shrink-0 text-teal-800" />
          <div>
            <div className="text-xs font-semibold text-ink">
              Call Audio Speech Scan (faster-whisper · opt-in PIN / OTP / CVV detector)
            </div>
            <p className="text-[11.5px] text-ink-secondary">
              Transcribes audio/video calls, flags spoken PIN / OTP / CVV (masked ••••), and deletes the file immediately after scan.
            </p>
          </div>
        </div>

        <div>
          <input
            ref={inputRef}
            type="file"
            accept=".wav,.mp3,.m4a,.ogg,.flac,.mp4,.mov,.webm"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await handleScan(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-teal-800 px-3 text-xs font-medium text-white hover:bg-teal-900 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {busy ? "Transcribing locally…" : "Scan Audio Speech"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          {error}
        </div>
      )}

      {report && (
        <div className="mt-4 space-y-3 border-t border-line pt-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
            <span>
              {report.file_name} · {report.detected_language ?? "?"} · {report.duration_sec ?? 0}s
            </span>
            <span>model: faster-whisper {report.model_size}</span>
          </div>

          {report.disclosures.length === 0 && report.intent_leads.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              No spoken PIN / OTP / CVV disclosures or suspicious intent leads detected.
            </div>
          ) : (
            <div className="space-y-2">
              {report.disclosures.map((d, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-red-200 bg-red-50/70 px-3 py-2.5 text-red-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <ShieldAlert className="h-4 w-4 text-red-700" />
                      Spoken {d.label} disclosed ({d.digit_count} digits, masked)
                    </span>
                    <code className="rounded bg-[#F4F1EA] px-1.5 py-0.5 font-mono text-[10.5px] text-red-900">
                      {d.locator}
                    </code>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-red-900">{d.redacted_excerpt}</p>
                </div>
              ))}

              {report.intent_leads.map((lead, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-amber-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-4 w-4 text-amber-700" />
                      {lead.predicted_class} ({Math.round(lead.probability * 100)}%)
                    </span>
                    <code className="rounded bg-[#F4F1EA] px-1.5 py-0.5 font-mono text-[10.5px] text-amber-900">
                      {lead.locator}
                    </code>
                  </div>
                  <p className="mt-1 text-amber-900">{lead.text}</p>
                </div>
              ))}
            </div>
          )}

          {report.segments.length > 0 && (
            <details className="rounded-md border border-line bg-subtle/60">
              <summary className="cursor-pointer px-3 py-2 text-[11px] font-medium text-ink-secondary">
                Transcript ({report.segments.length} segments)
              </summary>
              <div className="divide-y divide-line border-t border-line px-3 py-1 font-mono text-[10.5px] text-ink-secondary">
                {report.segments.map((s, i) => (
                  <div key={i} className="py-1.5">
                    <span className="mr-2 text-ink-muted tabular-nums">
                      [{s.start_sec.toFixed(1)}s–{s.end_sec.toFixed(1)}s]
                    </span>
                    {s.text}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
