"use client";

import React, { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  AudioLines,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquareText,
  Radio,
  ShieldCheck,
  Upload,
  Video,
} from "lucide-react";
import type { EvidenceFile } from "@/lib/types";
import { humanizeFileType } from "@/lib/humanize";
import { EASE_OUT } from "@/lib/motion";

interface FilesVaultViewProps {
  files: EvidenceFile[];
  busy: boolean;
  localPrivacyMode: boolean;
  onToggleLocalPrivacyMode: (val: boolean) => void;
  onUploadFiles: (files: File[]) => Promise<void>;
}

const ALLOWED_EXTS = [
  ".csv",
  ".txt",
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".wav",
  ".mp4",
  ".mov",
  ".webm",
];

const FILE_ICON: Record<EvidenceFile["source_type"], React.ReactNode> = {
  BANK_CSV: <FileSpreadsheet className="h-5 w-5 text-emerald-700" strokeWidth={1.75} />,
  CDR_CSV: <Radio className="h-5 w-5 text-amber-700" strokeWidth={1.75} />,
  WHATSAPP_TXT: <MessageSquareText className="h-5 w-5 text-teal-700" strokeWidth={1.75} />,
  PDF_DOC: <FileText className="h-5 w-5 text-red-700" strokeWidth={1.75} />,
  IMAGE: <ImageIcon className="h-5 w-5 text-blue-700" strokeWidth={1.75} />,
  AUDIO_WAV: <AudioLines className="h-5 w-5 text-teal-800" strokeWidth={1.75} />,
  VIDEO_MP4: <Video className="h-5 w-5 text-[#1F497D]" strokeWidth={1.75} />,
  GRID_LOG: <Radio className="h-5 w-5 text-slate-600" strokeWidth={1.75} />,
};

export function FilesVaultView({
  files,
  busy,
  localPrivacyMode,
  onToggleLocalPrivacyMode,
  onUploadFiles,
}: FilesVaultViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [dragging, setDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingUploadName, setPendingUploadName] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleCopy = async (ef: EvidenceFile) => {
    try {
      await navigator.clipboard.writeText(ef.sha256_hash);
      setCopiedId(ef.file_id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const validateAndUpload = async (selected: FileList | File[]) => {
    const list = Array.from(selected);
    if (list.length === 0) return;
    const bad = list.find((f) => !ALLOWED_EXTS.some((ext) => f.name.toLowerCase().endsWith(ext)));
    if (bad) {
      setUploadError(
        `Unsupported file "${bad.name}". Drop CSV, TXT, PDF, JPG, PNG, WAV, or MP4/MOV/WebM video.`
      );
      return;
    }
    setUploadError(null);
    setPendingUploadName(list.map((f) => f.name).join(", "));
    try {
      await onUploadFiles(list);
    } finally {
      setPendingUploadName(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Zero-PII Client-Side Privacy Toggle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck
            className={`h-5 w-5 ${localPrivacyMode ? "text-emerald-700" : "text-[#1F497D]"}`}
          />
          <div>
            <div className="text-xs font-bold text-slate-900">
              {localPrivacyMode
                ? "Zero-PII Browser-Only Scan ON (0 bytes sent to cloud DB)"
                : "Vault Intake Mode (Persists to local FastAPI / Neon DB)"}
            </div>
            <p className="text-[11.5px] text-slate-600">
              SHA-256 locks <strong>post-intake byte integrity</strong>; pre-intake origin
              authenticity must still be corroborated via bank/telecom records and seizure custody.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={localPrivacyMode}
          onClick={() => onToggleLocalPrivacyMode(!localPrivacyMode)}
          className={`pressable inline-flex min-h-[36px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
            localPrivacyMode
              ? "border-emerald-300 bg-emerald-50 text-emerald-950"
              : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              localPrivacyMode ? "bg-emerald-600" : "bg-slate-400"
            }`}
          />
          {localPrivacyMode ? "Zero-PII Local Mode: ON" : "Enable Zero-PII Local Mode"}
        </button>
      </div>

      {/* Tactile Drag-and-Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) {
            await validateAndUpload(e.dataTransfer.files);
          }
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-[transform,border-color,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          dragging
            ? "scale-[0.99] border-[#1F497D] bg-blue-50/75"
            : "border-slate-300 bg-white hover:border-slate-400"
        }`}
      >
        <Upload
          className={`h-6 w-6 transition-transform duration-150 ${
            dragging ? "-translate-y-0.5 text-[#1F497D]" : "text-[#1F497D]"
          }`}
          strokeWidth={1.75}
        />
        <div className="text-sm font-semibold text-slate-900">
          Add evidence file(s) or video to {localPrivacyMode ? "local RAM scanner" : "read-only vault"}
        </div>
        <p className="text-xs text-slate-600">
          Drag and drop one or more CSV, TXT, PDF, JPG, PNG, WAV, or MP4/MOV/WebM files (any filename).
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp4,.mov,.webm"
          onChange={async (e) => {
            if (e.target.files?.length) await validateAndUpload(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="pressable mt-1 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1F497D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16375F] disabled:opacity-50"
        >
          {busy ? "Hashing & analyzing…" : "Choose evidence file(s)"}
        </button>

        {uploadError && (
          <div
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-900"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-700" />
            {uploadError}
          </div>
        )}
      </div>

      {/* Transient Upload Settlement Row */}
      <AnimatePresence>
        {(busy || pendingUploadName) && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="rounded-xl border border-[#1F497D]/30 bg-white p-3.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
              <span>Hashing &amp; scanning {pendingUploadName ?? "artifact"}…</span>
              <span className="font-mono text-[11px] text-[#1F497D]">
                {localPrivacyMode ? "Browser RAM · 0 Upload" : "SHA-256 + Triage"}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <motion.div
                className="h-full w-full origin-left rounded-full bg-[#1F497D]"
                initial={{ scaleX: 0.08 }}
                animate={{ scaleX: 0.92 }}
                transition={{ duration: 0.65, ease: EASE_OUT }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Vault File Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {files.map((ef) => {
          const isLocalBlob = ef.vault_copy_path.startsWith("blob:");
          const openHref = isLocalBlob
            ? ef.vault_copy_path
            : `/api/files/${encodeURIComponent(ef.file_id)}/raw`;
          return (
            <div
              key={ef.file_id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {FILE_ICON[ef.source_type]}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-500">
                        {humanizeFileType(ef.source_type)}
                      </div>
                      <div
                        className="truncate text-sm font-semibold text-slate-900"
                        title={ef.original_name}
                      >
                        {ef.original_name}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                    <Lock className="h-3 w-3 text-emerald-700" />
                    {isLocalBlob ? "Local RAM SHA-256" : "Post-intake SHA-256"}
                  </span>
                </div>

                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[10.5px] break-all text-slate-600 tabular-nums">
                  SHA-256: {ef.sha256_hash}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={openHref}
                  target="_blank"
                  rel="noreferrer"
                  className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#1F497D] hover:bg-slate-50"
                >
                  Open file
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy(ef)}
                  className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copiedId === ef.file_id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy hash
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
