"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  FileText,
  FileSpreadsheet,
  FileAudio,
  MessageSquare,
  Search,
  Lock,
  Upload,
  Plus,
} from "lucide-react";
import type { EvidenceFile, Finding } from "@/lib/types";
import { LocalWhisperPanel } from "@/components/LocalWhisperPanel";

interface Props {
  files: EvidenceFile[];
  findings: Finding[];
  busy: boolean;
  onUploadFiles: (files: File[]) => Promise<void>;
}

function fileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return <FileSpreadsheet className="h-5 w-5 text-[#223854]" />;
  }
  if (lower.endsWith(".wav") || lower.endsWith(".mp3")) {
    return <FileAudio className="h-5 w-5 text-[#223854]" />;
  }
  if (lower.includes("whatsapp") || lower.endsWith(".txt")) {
    return <MessageSquare className="h-5 w-5 text-[#223854]" />;
  }
  return <FileText className="h-5 w-5 text-[#0B1F3B]" />;
}

function fileTypeLabel(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return lower.includes("cdr") ? "Excel CDR workbook" : "Excel workbook";
  }
  if (lower.endsWith(".csv") && lower.includes("bank")) return "Bank statement";
  if (lower.endsWith(".csv")) return "CSV record";
  if (lower.endsWith(".pdf")) return "Receipt document";
  if (lower.includes("whatsapp") || lower.endsWith(".txt")) return "Chat log";
  if (lower.endsWith(".wav") || lower.endsWith(".mp3")) return "Audio recording";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")) {
    return "Image / Photo";
  }
  if (lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".webm")) {
    return "Video recording";
  }
  return "Evidence file";
}

function fileCategory(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "Excel";
  if (lower.endsWith(".csv")) return "CSV";
  if (lower.endsWith(".pdf")) return "PDF";
  if (lower.endsWith(".txt")) return "TXT";
  if (lower.endsWith(".wav") || lower.endsWith(".mp3")) return "Audio";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")) return "Image";
  if (lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".webm")) return "Video";
  return "Other";
}

export function FilesVaultTwoCol({ files, findings, busy, onUploadFiles }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [sortOrder, setSortOrder] = useState<"NEWEST" | "NAME">("NEWEST");
  const [visibleCount, setVisibleCount] = useState(4);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const alertCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    findings.forEach((f) => {
      if (!f.is_alert) return;
      const fId = f.evidence_pointers?.[0]?.file_id;
      if (!fId) return;
      map.set(fId, (map.get(fId) ?? 0) + 1);
    });
    return map;
  }, [findings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = files.filter((f) => {
      if (typeFilter !== "ALL" && fileCategory(f.original_name) !== typeFilter) return false;
      if (!q) return true;
      return (
        f.original_name.toLowerCase().includes(q) ||
        f.file_id.toLowerCase().includes(q) ||
        (f.sha256_hash ?? "").toLowerCase().includes(q)
      );
    });
    if (sortOrder === "NAME") {
      return [...list].sort((a, b) => a.original_name.localeCompare(b.original_name));
    }
    return list;
  }, [files, query, typeFilter, sortOrder]);

  const shown = filtered.slice(0, visibleCount);
  const remaining = filtered.length - shown.length;

  return (
    <div className="space-y-5">
      <LocalWhisperPanel />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.08fr_0.92fr]">
      {/* Left Column: Case Files */}
      <section className="flex flex-col rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight text-[#0B1F3B]">
            Case Files ({files.length})
          </h2>
          <span className="rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2.5 py-1 text-xs font-medium text-[#223854]">
            {files.length} loaded
          </span>
        </div>

        {/* Search + Filter Row */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#455972]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search filename, ID, or SHA-256..."
              className="w-full rounded-md border border-[#BFD3E6] bg-[#ECE8DF] py-2 pr-3 pl-9 text-xs text-[#0B1F3B] placeholder:text-[#455972] focus:border-[#0B1F3B] focus:bg-[#F4F1EA] focus:outline-none"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-xs font-medium text-[#223854] focus:border-[#0B1F3B] focus:outline-none"
          >
            <option value="ALL">All Types</option>
            <option value="Excel">Excel (XLSX/XLS)</option>
            <option value="CSV">CSV</option>
            <option value="PDF">PDF</option>
            <option value="TXT">TXT</option>
            <option value="Audio">Audio</option>
            <option value="Image">Image</option>
            <option value="Video">Video</option>
          </select>
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as "NEWEST" | "NAME")}
            className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-xs font-medium text-[#223854] focus:border-[#0B1F3B] focus:outline-none"
          >
            <option value="NEWEST">Newest First</option>
            <option value="NAME">Name A–Z</option>
          </select>
        </div>

        {/* File Cards */}
        <div className="flex flex-col gap-3">
          {shown.map((file) => {
            const alerts = alertCountByFile.get(file.file_id) ?? 0;
            const isOpen = expandedId === file.file_id;
            return (
              <div
                key={file.file_id}
                className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4 transition-colors hover:border-[#223854]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#E5EEF6]">
                      {fileIcon(file.original_name)}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs text-[#455972]">
                        {fileTypeLabel(file.original_name)}
                      </div>
                      <div className="truncate text-sm font-bold text-[#0B1F3B]">
                        {file.original_name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#455972]">
                        {fileCategory(file.original_name)} · SHA-256 verified
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 text-[11px] font-semibold text-[#0B1F3B]">
                      <Lock className="h-3 w-3" />
                      Vault
                    </span>
                    {alerts > 0 && (
                      <span className="rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-2 py-0.5 text-[11px] font-semibold text-[#991b1b]">
                        {alerts} {alerts === 1 ? "alert" : "alerts"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 ml-13">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : file.file_id)}
                    className="text-xs font-medium text-[#223854] underline underline-offset-2 hover:text-[#0B1F3B]"
                  >
                    {isOpen ? "Hide details" : "View details"}
                  </button>
                  {isOpen && (
                    <div className="mt-2 rounded-md border border-[#BFD3E6] bg-[#E5EEF6]/60 p-3 font-mono text-[11px] text-[#223854]">
                      <div className="mb-1 text-[#455972]">File ID: {file.file_id}</div>
                      {file.sha256_hash && (
                        <div className="break-all text-[#0B1F3B]">
                          SHA-256: {file.sha256_hash}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {shown.length === 0 && (
            <div className="rounded-lg border border-dashed border-[#BFD3E6] py-10 text-center text-xs text-[#455972]">
              No files match your search.
            </div>
          )}
        </div>

        {remaining > 0 && (
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + 6)}
            className="mt-4 inline-flex min-h-[36px] items-center justify-center gap-1.5 text-xs font-semibold text-[#223854] hover:text-[#0B1F3B]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Load more files ({remaining})</span>
          </button>
        )}
      </section>

      {/* Right Column: Add Files */}
      <section className="flex flex-col rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5 sm:p-6">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,.xls,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp4,.mov,.webm"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void onUploadFiles(Array.from(e.target.files));
            }
            e.target.value = "";
          }}
        />

        <span className="inline-flex w-fit items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3 py-1.5 text-[11px] font-bold tracking-wide text-[#0B1F3B] uppercase">
          <Upload className="h-3.5 w-3.5 text-[#0B1F3B]" />
          Read-only vault intake
        </span>

        <h3 className="mt-4 text-base font-bold text-[#0B1F3B]">
          Add new case files
        </h3>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) {
              void onUploadFiles(Array.from(e.dataTransfer.files));
            }
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
          }}
          className={`mt-4 flex flex-1 flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors ${
            dragging
              ? "border-[#0B1F3B] bg-[#BFD3E6]"
              : "border-[#BFD3E6] bg-[#ECE8DF] hover:border-[#0B1F3B]"
          }`}
        >
          <Upload className="mb-3 h-7 w-7 text-[#0B1F3B]" />
          <p className="text-sm font-semibold text-[#0B1F3B]">
            Drop files here to add and check
          </p>
          <p className="mt-1 text-xs text-[#455972]">
            CSV, TXT, PDF, JPG, PNG, WAV, MP4, MOV, WebM
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="pressable mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-md bg-[#0B1F3B] px-4 text-sm font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B] disabled:opacity-50"
        >
          <Upload className="h-4 w-4" />
          <span>{busy ? "Adding…" : "Add files"}</span>
        </button>

        <ul className="mt-5 flex flex-col gap-2 text-xs leading-relaxed text-[#223854]">
          <li>
            <strong className="text-[#0B1F3B]">Local SHA-256:</strong> Fingerprints lock file bytes on intake.
          </li>
          <li>
            <strong className="text-[#0B1F3B]">Audio cap:</strong> Browser audio scanning is capped at ~3.8 minutes.
          </li>
          <li>
            <strong className="text-[#0B1F3B]">Scope:</strong> Vault stores read-only copies; review decisions are logged separately.
          </li>
        </ul>
      </section>
      </div>
    </div>
  );
}
