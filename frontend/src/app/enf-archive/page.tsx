"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  HardDrive,
  Lock,
  Radio,
  Save,
  Scissors,
  Trash2,
  Upload,
} from "lucide-react";
import { analyzePcmSamples, sha256Bytes, type PcmEnfAnalysis } from "@/lib/forensicScanner";
import {
  analyzeAndMatchAgainstIndiaRef,
  decodeMediaForEnf,
  formatMmSs,
  type CollapsedIndiaRef,
  type EnfLabAnalysisResult,
} from "@/lib/enfMatcher";
import { EnfMatchChart } from "@/components/EnfMatchChart";

interface SavedEnfRef {
  id: string;
  label: string;
  start_ist: string;
  end_ist: string;
  duration_sec: number;
  harmonic_hz: number;
  snr_db: number;
  mean_freq_hz: number;
  min_freq_hz: number;
  max_freq_hz: number;
  freqs: number[];
  source_name: string;
  source_sha256: string;
  created_at_utc: string;
  storage?: "neon" | "local";
}

interface ExtractedDraft {
  fileName: string;
  fileSizeBytes: number;
  durationSec: number;
  sha256: string;
  enf: PcmEnfAnalysis;
}

interface MultiArchiveMatchResult {
  bestRefLabel: string;
  bestRefId: string;
  bestRefStorage: string;
  analysis: EnfLabAnalysisResult;
  checkedCount: number;
}

const LOCAL_STORAGE_KEY = "sakshya_enf_references_v1";

function toLocalDatetimeInputIst(ms: number): string {
  const ist = new Date(ms + 5.5 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}`;
}

function localDatetimeInputToIsoIst(val: string): string {
  const trimmed = val.trim();
  if (!trimmed) return new Date().toISOString();
  const withSec = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return `${withSec}+05:30`;
}

function readLocalRefs(): SavedEnfRef[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedEnfRef[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRefs(list: SavedEnfRef[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

function toCollapsedRef(r: SavedEnfRef): CollapsedIndiaRef {
  return {
    start_ist: r.start_ist,
    end_ist: r.end_ist,
    total_seconds: r.freqs.length,
    total_minutes: Number((r.freqs.length / 60).toFixed(1)),
    overlap_pearson_r: 1,
    median_snr_db: r.snr_db,
    mean_freq_hz: r.mean_freq_hz,
    min_freq_hz: r.min_freq_hz,
    max_freq_hz: r.max_freq_hz,
    freqs: r.freqs,
    snr: r.freqs.map(() => r.snr_db),
  };
}

function readFileBytesSafely(file: File): Promise<Uint8Array> {
  return file
    .arrayBuffer()
    .then((buf) => new Uint8Array(buf))
    .catch(
      () =>
        new Promise<Uint8Array>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (reader.result instanceof ArrayBuffer) {
              resolve(new Uint8Array(reader.result));
            } else {
              reject(new Error("Could not read file bytes."));
            }
          };
          reader.onerror = () => {
            reject(
              new Error(
                "Browser could not read this file (common if it is still downloading, inside a phone USB/MTP or OneDrive cloud folder, or locked by another app). Copy the file to a local folder like Downloads and select it again."
              )
            );
          };
          reader.readAsArrayBuffer(file);
        })
    );
}

function formatIstDisplay(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return (
    new Date(ms).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }) + " IST"
  );
}

export default function EnfArchivePage() {
  const contribInputRef = useRef<HTMLInputElement>(null);
  const queryInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"CONTRIBUTE" | "MATCH">("CONTRIBUTE");
  const [storageMode, setStorageMode] = useState<"neon" | "local">("neon");
  const [refs, setRefs] = useState<SavedEnfRef[]>([]);
  const [bundledRef, setBundledRef] = useState<CollapsedIndiaRef | null>(null);
  const [includeBundled, setIncludeBundled] = useState(true);
  const [loadingRefs, setLoadingRefs] = useState(true);

  // Contribute state
  const [extracting, setExtracting] = useState(false);
  const [draft, setDraft] = useState<ExtractedDraft | null>(null);
  const [refLabel, setRefLabel] = useState("");
  const [refStartInput, setRefStartInput] = useState(() => toLocalDatetimeInputIst(Date.now()));
  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [contribError, setContribError] = useState<string | null>(null);

  // Match state
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<MultiArchiveMatchResult | null>(null);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    const localList = readLocalRefs();
    try {
      const res = await fetch("/api/enf/references", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as {
          storage: "neon" | "local_only";
          references: SavedEnfRef[];
        };
        if (json.storage === "neon") {
          setStorageMode("neon");
          const mergedIds = new Set(json.references.map((r) => r.id));
          const merged = [
            ...json.references,
            ...localList.filter((lr) => !mergedIds.has(lr.id)),
          ];
          setRefs(merged);
          setLoadingRefs(false);
          return;
        }
      }
    } catch {
      // fall through to local
    }
    setStorageMode("local");
    setRefs(localList);
    setLoadingRefs(false);
  }, []);

  useEffect(() => {
    void loadRefs();
    fetch("/enf/india_grid_ref_20261222.json")
      .then((r) => (r.ok ? (r.json() as Promise<CollapsedIndiaRef>) : null))
      .then((json) => {
        if (json) setBundledRef(json);
      })
      .catch(() => {});
  }, [loadRefs]);

  const handleExtractReference = async (file: File) => {
    setExtracting(true);
    setContribError(null);
    setSaveBanner(null);
    try {
      const bytes = await readFileBytesSafely(file);
      const [sha, decoded] = await Promise.all([sha256Bytes(bytes), decodeMediaForEnf(bytes)]);
      const enf = analyzePcmSamples(decoded.samples, decoded.sampleRate);
      setDraft({
        fileName: file.name,
        fileSizeBytes: file.size,
        durationSec: decoded.durationSec,
        sha256: sha,
        enf,
      });
      if (!refLabel.trim()) {
        const cleanBase = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        setRefLabel(`Live Reference — ${cleanBase.slice(0, 48)}`);
      }
      const approxStartMs =
        file.lastModified && file.lastModified > 1_000_000_000_000
          ? file.lastModified - Math.round(decoded.durationSec * 1000)
          : Date.now() - Math.round(decoded.durationSec * 1000);
      setRefStartInput(toLocalDatetimeInputIst(approxStartMs));
    } catch (err) {
      setContribError(
        err instanceof Error
          ? err.message
          : "Could not decode audio track from this file. Try WAV, MP4, MOV, WebM, MP3, or M4A."
      );
    } finally {
      setExtracting(false);
      if (contribInputRef.current) contribInputRef.current.value = "";
    }
  };

  const handleSaveReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (draft.enf.freqsHz50Scale.length < 30) {
      setContribError("Reference recording must yield at least 30 seconds of 50 Hz samples.");
      return;
    }
    if (draft.enf.snrDbMedian < 5) {
      setContribError(
        `Extracted 50 Hz SNR (${draft.enf.snrDbMedian.toFixed(1)} dB) is too weak (< 5 dB). Record indoors near mains-powered lighting or chargers.`
      );
      return;
    }
    setSaving(true);
    setContribError(null);
    setSaveBanner(null);

    const startIst = localDatetimeInputToIsoIst(refStartInput);
    const endIst = new Date(
      Date.parse(startIst) + draft.enf.freqsHz50Scale.length * 1000
    ).toISOString();
    const cleanLabel = refLabel.trim() || `Reference ${draft.fileName}`;

    try {
      if (storageMode === "neon") {
        const res = await fetch("/api/enf/references", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            label: cleanLabel,
            start_ist: startIst,
            end_ist: endIst,
            harmonic_hz: draft.enf.harmonicUsedHz,
            snr_db: draft.enf.snrDbMedian,
            freqs: draft.enf.freqsHz50Scale,
            source_name: draft.fileName,
            source_sha256: draft.sha256,
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { reference: SavedEnfRef };
          setRefs((prev) => [json.reference, ...prev]);
          setSaveBanner(
            `Saved "${json.reference.label}" (${json.reference.duration_sec}s, 0 bytes of video uploaded) to Neon Postgres!`
          );
          setDraft(null);
          setRefLabel("");
          setSaving(false);
          return;
        }
        const errJson = (await res.json().catch(() => ({}))) as { detail?: string };
        if (res.status !== 503) {
          throw new Error(errJson.detail || `Failed to save reference (HTTP ${res.status})`);
        }
      }

      // Local browser fallback when Neon is unavailable
      const freqs = draft.enf.freqsHz50Scale.map((v) => Number(v.toFixed(5)));
      const localRef: SavedEnfRef = {
        id: `ENF-${draft.sha256.slice(0, 10).toUpperCase()}`,
        label: cleanLabel,
        start_ist: startIst,
        end_ist: endIst,
        duration_sec: freqs.length,
        harmonic_hz: draft.enf.harmonicUsedHz,
        snr_db: Number(draft.enf.snrDbMedian.toFixed(2)),
        mean_freq_hz: Number((freqs.reduce((a, b) => a + b, 0) / freqs.length).toFixed(5)),
        min_freq_hz: Math.min(...freqs),
        max_freq_hz: Math.max(...freqs),
        freqs,
        source_name: draft.fileName,
        source_sha256: draft.sha256,
        created_at_utc: new Date().toISOString(),
        storage: "local",
      };
      const nextLocal = [localRef, ...readLocalRefs().filter((r) => r.id !== localRef.id)];
      writeLocalRefs(nextLocal);
      setRefs((prev) => [localRef, ...prev.filter((r) => r.id !== localRef.id)]);
      setSaveBanner(
        `Saved "${localRef.label}" (${localRef.duration_sec}s) locally in browser storage.`
      );
      setDraft(null);
      setRefLabel("");
    } catch (err) {
      setContribError(err instanceof Error ? err.message : "Could not save reference.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRef = async (refItem: SavedEnfRef) => {
    if (refItem.storage === "local") {
      const next = readLocalRefs().filter((r) => r.id !== refItem.id);
      writeLocalRefs(next);
      setRefs((prev) => prev.filter((r) => r.id !== refItem.id));
      return;
    }
    try {
      const res = await fetch(`/api/enf/references?id=${encodeURIComponent(refItem.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setRefs((prev) => prev.filter((r) => r.id !== refItem.id));
      }
    } catch {
      // ignore transient errors
    }
  };

  const handleMatchQuery = async (file: File) => {
    const candidates: Array<{ id: string; label: string; storage: string; ref: CollapsedIndiaRef }> =
      refs.map((r) => ({
        id: r.id,
        label: r.label,
        storage: r.storage === "local" ? "Local Browser" : "Neon DB",
        ref: toCollapsedRef(r),
      }));

    if (includeBundled && bundledRef) {
      candidates.push({
        id: "BUNDLED-20261222",
        label: "22 Dec 2026 Indian 3-Phone Archive (14:50–16:36 IST)",
        storage: "Bundled Archive",
        ref: bundledRef,
      });
    }

    if (candidates.length === 0) {
      setMatchError("No saved reference windows yet. Contribute at least one 50 Hz reference first.");
      return;
    }

    setMatching(true);
    setMatchError(null);
    setMatchResult(null);
    try {
      const bytes = await readFileBytesSafely(file);
      const safeBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const memoryFile = new File([safeBuffer], file.name, {
        type: file.type,
        lastModified: file.lastModified,
      });

      let best: MultiArchiveMatchResult | null = null;
      let bestScore = -Infinity;

      for (const cand of candidates) {
        const analysis = await analyzeAndMatchAgainstIndiaRef(memoryFile, cand.ref);
        const isMatched = Boolean(analysis.primaryMatch?.matched);
        const rVal = analysis.primaryMatch?.correlationR ?? -1;
        const rmsePenalty = (analysis.primaryMatch?.rmseMhz ?? 50) / 1000;
        const score = (isMatched ? 100 : 0) + rVal - rmsePenalty;
        if (score > bestScore) {
          bestScore = score;
          best = {
            bestRefLabel: cand.label,
            bestRefId: cand.id,
            bestRefStorage: cand.storage,
            analysis,
            checkedCount: candidates.length,
          };
        }
      }
      setMatchResult(best);
    } catch (err) {
      setMatchError(
        err instanceof Error
          ? err.message
          : "Could not decode audio track from this file. Try WAV, MP4, MOV, WebM, MP3, or M4A."
      );
    } finally {
      setMatching(false);
      if (queryInputRef.current) queryInputRef.current.value = "";
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      {/* Header */}
      <section className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded border border-[#0B1F3B]/20 bg-[#E5EEF6] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0B1F3B]">
                <Radio className="h-3.5 w-3.5" />
                Live 50 Hz Reference Builder
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                  storageMode === "neon"
                    ? "border-[#0F766E]/35 bg-[#ecfdf5] text-[#0F766E]"
                    : "border-[#BFD3E6] bg-[#F4F1EA] text-[#455972]"
                }`}
              >
                {storageMode === "neon" ? (
                  <>
                    <Database className="h-3 w-3" /> Neon Postgres Connected
                  </>
                ) : (
                  <>
                    <HardDrive className="h-3 w-3" /> Local Browser Storage
                  </>
                )}
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3B] sm:text-3xl">
              Live 50 Hz ENF Reference Archive
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#223854]">
              Record any reference video or audio today, extract its 50 Hz power-grid hum 100% inside
              your browser, and store only the numeric frequency curve (~10–40 KB, zero media
              uploaded) with its IST timestamp. Any other phone recording from the same time window
              can then be verified and matched against your saved archive.
            </p>
          </div>

          <Link
            href="/enf-lab"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3.5 text-xs font-semibold text-[#0B1F3B] hover:border-[#0B1F3B] hover:bg-[#E5EEF6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>22 Dec Scientific Proof Lab</span>
          </Link>
        </div>

        {/* Mode Switcher */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#BFD3E6] pt-4">
          <button
            type="button"
            onClick={() => setMode("CONTRIBUTE")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-4 text-xs font-semibold transition-colors ${
              mode === "CONTRIBUTE"
                ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                : "border-[#BFD3E6] bg-[#F4F1EA] text-[#0B1F3B] hover:bg-[#E5EEF6]"
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>1. Contribute Reference Window</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("MATCH")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-4 text-xs font-semibold transition-colors ${
              mode === "MATCH"
                ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                : "border-[#BFD3E6] bg-[#F4F1EA] text-[#0B1F3B] hover:bg-[#E5EEF6]"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>2. Match Evidence Against Archive ({refs.length + (bundledRef ? 1 : 0)})</span>
          </button>
          <span className="ml-auto inline-flex items-center gap-1 font-mono text-[11px] text-[#455972]">
            <Lock className="h-3.5 w-3.5" />
            Video/audio never leaves your device — only numeric Hz values are saved
          </span>
        </div>
      </section>

      {/* Mode 1: Contribute Reference */}
      {mode === "CONTRIBUTE" && (
        <section className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-6">
          <h2 className="text-base font-bold text-[#0B1F3B]">
            Step 1 — Extract &amp; Save a 50 Hz Reference Recording
          </h2>
          <p className="mt-1 text-xs text-[#455972]">
            Upload a clean indoor audio/video clip (at least 30 seconds) whose recording start time
            is known. Only the extracted 1 Hz-sampled 50 Hz trace + SHA-256 fingerprint is stored.
          </p>

          <input
            ref={contribInputRef}
            type="file"
            accept=".wav,.mp4,.mov,.webm,.mp3,.m4a,.ogg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleExtractReference(f);
            }}
          />

          <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-[#BFD3E6] bg-[#F4F1EA]/70 p-6 text-center">
            <Upload className="h-6 w-6 text-[#0B1F3B]" />
            <div className="text-sm font-semibold text-[#0B1F3B]">
              {extracting
                ? "Decoding audio & extracting 50 Hz power-grid curve locally…"
                : "Choose a reference audio or video file (≥ 30 seconds)"}
            </div>
            <button
              type="button"
              disabled={extracting}
              onClick={() => contribInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{extracting ? "Extracting 50 Hz…" : "Select Reference Media"}</span>
            </button>
          </div>

          {contribError && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-[#991b1b]/35 bg-[#fef2f2] px-4 py-2.5 text-xs font-medium text-[#991b1b]"
            >
              {contribError}
            </div>
          )}

          {saveBanner && (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded-md border border-[#0F766E]/35 bg-[#ecfdf5] px-4 py-2.5 text-xs font-semibold text-[#0F766E]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{saveBanner}</span>
            </div>
          )}

          {draft && (
            <form onSubmit={handleSaveReference} className="mt-5 flex flex-col gap-4 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#BFD3E6] pb-3">
                <div>
                  <div className="font-mono text-xs font-bold text-[#0B1F3B]">{draft.fileName}</div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-[#455972]">
                    SHA-256: {draft.sha256.slice(0, 24)}… · {draft.enf.freqsHz50Scale.length}s extracted ·{" "}
                    {draft.enf.harmonicUsedHz} Hz harmonic · SNR {draft.enf.snrDbMedian.toFixed(1)} dB
                  </div>
                </div>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                    draft.enf.snrDbMedian >= 10 && draft.enf.freqsHz50Scale.length >= 30
                      ? "border-[#0F766E]/35 bg-[#ecfdf5] text-[#0F766E]"
                      : "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]"
                  }`}
                >
                  {draft.enf.snrDbMedian >= 10 && draft.enf.freqsHz50Scale.length >= 30
                    ? "Ready to Archive"
                    : "Low SNR / Short Clip"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ref-label" className="block text-xs font-semibold text-[#0B1F3B]">
                    Reference Label
                  </label>
                  <input
                    id="ref-label"
                    type="text"
                    required
                    value={refLabel}
                    onChange={(e) => setRefLabel(e.target.value)}
                    placeholder="e.g., Judge Demo Hall — Phone A"
                    className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ref-start" className="block text-xs font-semibold text-[#0B1F3B]">
                    Recording Start Time (IST)
                  </label>
                  <input
                    id="ref-start"
                    type="datetime-local"
                    step="1"
                    required
                    value={refStartInput}
                    onChange={(e) => setRefStartInput(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#FFFFFF] px-3 py-2 font-mono text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                  />
                </div>
              </div>

              <EnfMatchChart
                timesSec={draft.enf.timesSec}
                extractedFreqs={draft.enf.freqsHz50Scale}
                refOverlayFreqs={draft.enf.freqsHz50Scale.map(() => null)}
                refOverlayIst={draft.enf.freqsHz50Scale.map(() => null)}
                cuts={[]}
                harmonicUsedHz={draft.enf.harmonicUsedHz}
                snrDbMedian={draft.enf.snrDbMedian}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-[#455972]">
                  Payload size: ~{Math.max(1, Math.round((draft.enf.freqsHz50Scale.length * 9) / 1024))} KB of pure numeric Hz values.
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>
                    {saving
                      ? "Saving to archive…"
                      : storageMode === "neon"
                        ? "Save 50 Hz Trace to Neon DB"
                        : "Save 50 Hz Trace Locally"}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Mode 2: Match Evidence */}
      {mode === "MATCH" && (
        <section className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0B1F3B]">
                Step 2 — Match Any Recording Against Saved 50 Hz Archives
              </h2>
              <p className="mt-1 text-xs text-[#455972]">
                Upload a video or audio clip (e.g., recorded on a second phone). SakshyaTrace runs
                our strict physical overlap + correlation + cut detector against every saved
                reference window.
              </p>
            </div>
            {bundledRef && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0B1F3B]">
                <input
                  type="checkbox"
                  checked={includeBundled}
                  onChange={(e) => setIncludeBundled(e.target.checked)}
                  className="h-4 w-4 accent-[#0B1F3B]"
                />
                <span>Also check bundled 22 Dec archive</span>
              </label>
            )}
          </div>

          <input
            ref={queryInputRef}
            type="file"
            accept=".wav,.mp4,.mov,.webm,.mp3,.m4a,.ogg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleMatchQuery(f);
            }}
          />

          <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-[#BFD3E6] bg-[#F4F1EA]/70 p-6 text-center">
            <Activity className="h-6 w-6 text-[#0B1F3B]" />
            <div className="text-sm font-semibold text-[#0B1F3B]">
              {matching
                ? "Matching extracted 50 Hz curve against all saved reference windows…"
                : "Choose an audio or video file to verify against the archive"}
            </div>
            <button
              type="button"
              disabled={matching}
              onClick={() => queryInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{matching ? "Matching…" : "Select Audio / Video to Match"}</span>
            </button>
          </div>

          {matchError && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-[#991b1b]/35 bg-[#fef2f2] px-4 py-2.5 text-xs font-medium text-[#991b1b]"
            >
              {matchError}
            </div>
          )}

          {matchResult && (
            <div className="mt-5 flex flex-col gap-4">
              <div
                className={`rounded-lg border p-5 ${
                  matchResult.analysis.verdict === "MATCHED_CLEAN"
                    ? "border-[#0F766E]/35 bg-[#ecfdf5]/70"
                    : matchResult.analysis.verdict === "MATCHED_EDITED" ||
                        matchResult.analysis.verdict === "EDITED_UNMATCHED"
                      ? "border-[#991b1b]/35 bg-[#fef2f2]/80"
                      : "border-[#BFD3E6] bg-[#F4F1EA]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase text-[#0B1F3B]">
                    {matchResult.analysis.primaryMatch?.matched ? (
                      <CheckCircle2 className="h-4 w-4 text-[#0F766E]" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[#991b1b]" />
                    )}
                    Checked {matchResult.checkedCount} reference archive(s)
                  </span>
                  <span className="rounded border border-[#BFD3E6] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0B1F3B]">
                    Best window: {matchResult.bestRefLabel} ({matchResult.bestRefStorage})
                  </span>
                </div>

                <h3 className="mt-2 text-lg font-bold text-[#0B1F3B]">
                  {matchResult.analysis.verdictHeadline}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                  {matchResult.analysis.verdictDetail}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded border border-[#BFD3E6] bg-[#FFFFFF] p-2.5 text-center">
                    <div className="font-mono text-sm font-bold text-[#0B1F3B]">
                      {matchResult.analysis.primaryMatch?.matched
                        ? matchResult.analysis.primaryMatch.matchedIst
                        : "No Lock"}
                    </div>
                    <div className="text-[10.5px] text-[#455972]">Matched IST</div>
                  </div>
                  <div className="rounded border border-[#BFD3E6] bg-[#FFFFFF] p-2.5 text-center">
                    <div className="font-mono text-sm font-bold text-[#0B1F3B]">
                      r = {matchResult.analysis.primaryMatch?.correlationR.toFixed(4) ?? "—"}
                    </div>
                    <div className="text-[10.5px] text-[#455972]">
                      RMSE {matchResult.analysis.primaryMatch?.rmseMhz ?? "—"} mHz
                    </div>
                  </div>
                  <div className="rounded border border-[#BFD3E6] bg-[#FFFFFF] p-2.5 text-center">
                    <div className="font-mono text-sm font-bold text-[#0B1F3B]">
                      {matchResult.analysis.enf.harmonicUsedHz} Hz
                    </div>
                    <div className="text-[10.5px] text-[#455972]">
                      SNR {matchResult.analysis.enf.snrDbMedian.toFixed(1)} dB
                    </div>
                  </div>
                  <div className="rounded border border-[#BFD3E6] bg-[#FFFFFF] p-2.5 text-center">
                    <div className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[#0B1F3B]">
                      <Scissors className="h-3.5 w-3.5" />
                      {matchResult.analysis.cuts.length}
                    </div>
                    <div className="text-[10.5px] text-[#455972]">Detected Cuts</div>
                  </div>
                </div>
              </div>

              <EnfMatchChart
                timesSec={matchResult.analysis.enf.timesSec}
                extractedFreqs={matchResult.analysis.enf.freqsHz50Scale}
                refOverlayFreqs={matchResult.analysis.refOverlayFreqs}
                refOverlayIst={matchResult.analysis.refOverlayIst}
                cuts={matchResult.analysis.cuts}
                harmonicUsedHz={matchResult.analysis.enf.harmonicUsedHz}
                snrDbMedian={matchResult.analysis.enf.snrDbMedian}
              />
            </div>
          )}
        </section>
      )}

      {/* Saved Reference Archive Table */}
      <section className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#BFD3E6] pb-3">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#0B1F3B]">
              Saved 50 Hz Reference Windows ({refs.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#455972]">
              Every window below is automatically searched when matching evidence in Step 2.
            </p>
          </div>
        </div>

        {loadingRefs ? (
          <p className="py-6 text-center text-xs text-[#455972]">Loading saved 50 Hz archive…</p>
        ) : refs.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#455972]">
            No custom reference windows saved yet. Upload a ≥30s recording above to start building
            your live 50 Hz grid archive.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {refs.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-[#0B1F3B]">{r.label}</div>
                    <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10.5px] text-[#223854]">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>{formatIstDisplay(r.start_ist)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                        r.storage === "local"
                          ? "border-[#BFD3E6] bg-[#FFFFFF] text-[#455972]"
                          : "border-[#0F766E]/35 bg-[#ecfdf5] text-[#0F766E]"
                      }`}
                    >
                      {r.storage === "local" ? "Local" : "Neon DB"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRef(r)}
                      title="Delete reference window"
                      className="rounded p-1 text-[#455972] hover:bg-[#fef2f2] hover:text-[#991b1b]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="font-mono text-[10.5px] text-[#455972]">
                  {r.duration_sec}s · {r.harmonic_hz} Hz · SNR {r.snr_db.toFixed(1)} dB ·{" "}
                  {r.min_freq_hz.toFixed(3)}–{r.max_freq_hz.toFixed(3)} Hz
                </div>
                <div className="truncate font-mono text-[10px] text-[#455972]">
                  Source: {r.source_name} ({r.source_sha256.slice(0, 12)}…)
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
