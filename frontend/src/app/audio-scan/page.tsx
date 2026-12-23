"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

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

export default function CitizenAudioScanPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [asrAvailable, setAsrAvailable] = useState<boolean | null>(null);
  const [apiBase, setApiBase] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AsrResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { asr_available?: boolean; python_api_url?: string | null } | null) => {
        if (active) {
          setAsrAvailable(json?.asr_available === true);
          if (json?.python_api_url) setApiBase(json.python_api_url);
        }
      })
      .catch(() => {
        if (active) setAsrAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleScan = async (file: File) => {
    setBusy(true);
    setError(null);
    setReport(null);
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
      setError(
        err instanceof Error ? err.message : "Audio speech scan failed. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
      <header className="surface-chrome sticky top-0 z-20">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/verify"
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Citizen Shield
            </Link>
            <BrandLogo />
          </div>
          <Link
            href="/workbench"
            className="text-xs font-medium text-accent hover:underline"
          >
            Investigator Workbench
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <section className="rounded-lg border border-line-strong bg-surface p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
                Opt-In Call Audio Speech Scan (PIN / OTP / CVV)
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary sm:text-sm">
                Transcribes scam call recordings with <code className="font-mono text-xs">faster-whisper</code> and flags spoken PIN, OTP, CVV, password disclosures, and Hinglish scam coercion with masked digits.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                asrAvailable === true
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : asrAvailable === false
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-line bg-subtle text-ink-muted"
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
              {asrAvailable === true
                ? "Whisper API Connected"
                : asrAvailable === false
                ? "Whisper API Offline"
                : "Checking Engine…"}
            </span>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-md border border-line bg-subtle px-3.5 py-2.5 text-xs text-ink-secondary">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <p>
              <strong className="font-semibold text-ink">Explicit Opt-In Privacy Notice:</strong>{" "}
              Unlike{" "}
              <Link href="/verify" className="font-medium text-accent underline">
                /verify
              </Link>{" "}
              (which never leaves your browser), this speech scanner sends your selected audio file to the SakshyaTrace Python API for transcription. Spoken credentials are masked (<code className="font-mono">••••</code>) and the uploaded audio is deleted immediately after scanning.
            </p>
          </div>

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

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) await handleScan(f);
            }}
            className={`mt-5 flex flex-col items-start gap-3 rounded-lg border border-dashed p-5 transition-colors ${
              dragging
                ? "border-accent bg-accent-soft/70"
                : "border-line-strong bg-subtle hover:border-slate-400"
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-medium text-ink">
              <Upload className="h-4 w-4 text-accent" />
              Drop a call recording here or choose an audio file
            </div>
            <p className="font-mono text-[11px] text-ink-muted">
              WAV · MP3 · M4A · OGG · FLAC · MP4 · MOV · WebM · Max 25 MB
            </p>
            <button
              type="button"
              disabled={busy || asrAvailable === false}
              onClick={() => inputRef.current?.click()}
              className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
            >
              <AudioLines className="h-3.5 w-3.5" />
              {busy ? "Transcribing & scanning…" : "Select Audio File to Scan"}
            </button>
          </div>

          {asrAvailable === false && (
            <div
              role="status"
              className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
            >
              The Python Whisper API is not connected to this deployment yet. Set{" "}
              <code className="font-mono font-semibold">PYTHON_API_URL</code> in Vercel environment variables and redeploy to enable live call transcription.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
            >
              {error}
            </div>
          )}

          {report && (
            <div className="mt-6 space-y-4 border-t border-line pt-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                <span>
                  {report.file_name} · lang: {report.detected_language ?? "?"} ·{" "}
                  {report.duration_sec ?? 0}s
                </span>
                <span>faster-whisper {report.model_size}</span>
              </div>

              {report.disclosures.length === 0 && report.intent_leads.length === 0 ? (
                <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  No spoken PIN / OTP / CVV disclosures or scam coercion intent detected.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.disclosures.map((d, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-red-200 bg-red-50/80 px-3.5 py-3 text-red-950"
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
                      <p className="mt-1.5 font-mono text-[11.5px] text-red-900">
                        {d.redacted_excerpt}
                      </p>
                    </div>
                  ))}

                  {report.intent_leads.map((lead, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-amber-950"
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
                      <p className="mt-1.5 text-amber-950">{lead.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {report.segments.length > 0 && (
                <details className="rounded-md border border-line bg-subtle/60">
                  <summary className="cursor-pointer px-3.5 py-2 text-xs font-medium text-ink-secondary">
                    Redacted Transcript ({report.segments.length} segments)
                  </summary>
                  <div className="divide-y divide-line border-t border-line px-3.5 py-1 font-mono text-[11px] text-ink-secondary">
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

              {report.forensic_guardrail && (
                <p className="font-mono text-[10.5px] text-ink-muted">
                  {report.forensic_guardrail}
                </p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
