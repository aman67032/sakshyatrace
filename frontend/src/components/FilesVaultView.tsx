"use client";

import React, { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  AudioLines,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquareText,
  Radio,
  Search,
  ShieldCheck,
  Upload,
  Video,
} from "lucide-react";
import type { EvidenceFile, Finding, TimelineEvent } from "@/lib/types";
import { humanizeFileType } from "@/lib/humanize";
import { EASE_OUT } from "@/lib/motion";
import { LocalWhisperPanel } from "@/components/LocalWhisperPanel";
import {
  buildFileDateMap,
  DATA_CATEGORY_META,
  formatEvidenceDate,
  formatEvidenceDayKey,
  getDataCategory,
  type DataCategoryId,
} from "@/lib/evidenceSort";

interface FilesVaultViewProps {
  files: EvidenceFile[];
  events?: TimelineEvent[];
  findings?: Finding[];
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
  ".webp",
  ".bmp",
  ".svg",
  ".wav",
  ".mp4",
  ".mov",
  ".webm",
];

const FILE_ICON: Record<EvidenceFile["source_type"], React.ReactNode> = {
  BANK_CSV: <FileSpreadsheet className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  CDR_CSV: <Radio className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  WHATSAPP_TXT: <MessageSquareText className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  PDF_DOC: <FileText className="h-5 w-5 text-[#991b1b]" strokeWidth={1.75} />,
  IMAGE: <ImageIcon className="h-5 w-5 text-[#223854]" strokeWidth={1.75} />,
  AUDIO_WAV: <AudioLines className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  VIDEO_MP4: <Video className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  GRID_LOG: <Radio className="h-5 w-5 text-[#455972]" strokeWidth={1.75} />,
  IPDR_CSV: <Radio className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  SDR_CSV: <FileSpreadsheet className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  TOWER_DUMP_CSV: <Radio className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
  NCRP_CSV: <FileSpreadsheet className="h-5 w-5 text-[#991b1b]" strokeWidth={1.75} />,
  EMAIL_EML: <MessageSquareText className="h-5 w-5 text-[#223854]" strokeWidth={1.75} />,
  STRUCTURED_LOG: <FileText className="h-5 w-5 text-[#223854]" strokeWidth={1.75} />,
  DOCX_DOC: <FileText className="h-5 w-5 text-[#223854]" strokeWidth={1.75} />,
  ARCHIVE_ZIP: <FileSpreadsheet className="h-5 w-5 text-[#0B1F3B]" strokeWidth={1.75} />,
};

type GroupMode = "BY_TYPE" | "BY_DATE" | "FLAT";
type SortMode = "DATE_DESC" | "DATE_ASC" | "NAME_ASC" | "FINDINGS_DESC";

export function FilesVaultView({
  files,
  events = [],
  findings = [],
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
  const [query, setQuery] = useState("");
  const [groupMode, setGroupMode] = useState<GroupMode>("BY_TYPE");
  const [sortMode, setSortMode] = useState<SortMode>("DATE_DESC");
  const [categoryFilter, setCategoryFilter] = useState<DataCategoryId | "ALL">("ALL");
  const [tz, setTz] = useState<"IST" | "UTC">("IST");
  const inputRef = useRef<HTMLInputElement>(null);

  const fileDates = useMemo(() => buildFileDateMap(events), [events]);

  const findingCounts = useMemo(() => {
    const map = new Map<string, { total: number; alerts: number }>();
    for (const fnd of findings) {
      const seen = new Set<string>();
      for (const ptr of fnd.evidence_pointers) {
        if (seen.has(ptr.file_id)) continue;
        seen.add(ptr.file_id);
        const cur = map.get(ptr.file_id) ?? { total: 0, alerts: 0 };
        cur.total += 1;
        if (fnd.is_alert) cur.alerts += 1;
        map.set(ptr.file_id, cur);
      }
    }
    return map;
  }, [findings]);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = files.filter((ef) => {
      if (categoryFilter !== "ALL" && getDataCategory(ef.source_type) !== categoryFilter) {
        return false;
      }
      if (q) {
        return (
          ef.original_name.toLowerCase().includes(q) ||
          ef.sha256_hash.toLowerCase().includes(q) ||
          ef.file_id.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortMode === "NAME_ASC") {
        return a.original_name.localeCompare(b.original_name);
      }
      if (sortMode === "FINDINGS_DESC") {
        const fa = findingCounts.get(a.file_id)?.alerts ?? 0;
        const fb = findingCounts.get(b.file_id)?.alerts ?? 0;
        if (fa !== fb) return fb - fa;
        return (findingCounts.get(b.file_id)?.total ?? 0) - (findingCounts.get(a.file_id)?.total ?? 0);
      }
      const da = fileDates.get(a.file_id)?.earliestMs;
      const db = fileDates.get(b.file_id)?.earliestMs;
      if (da === null || da === undefined) {
        if (db === null || db === undefined) return a.original_name.localeCompare(b.original_name);
        return 1;
      }
      if (db === null || db === undefined) return -1;
      return sortMode === "DATE_ASC" ? da - db : db - da;
    });
  }, [files, query, categoryFilter, sortMode, fileDates, findingCounts]);

  const groupedSections = useMemo(() => {
    if (groupMode === "FLAT") {
      return [{ key: "ALL", title: `All Evidence Files (${filteredFiles.length})`, items: filteredFiles }];
    }
    if (groupMode === "BY_TYPE") {
      const map = new Map<DataCategoryId, EvidenceFile[]>();
      for (const ef of filteredFiles) {
        const cat = getDataCategory(ef.source_type);
        const list = map.get(cat) ?? [];
        list.push(ef);
        map.set(cat, list);
      }
      return Array.from(map.entries())
        .sort((a, b) => DATA_CATEGORY_META[a[0]].order - DATA_CATEGORY_META[b[0]].order)
        .map(([cat, items]) => ({
          key: cat,
          title: `${DATA_CATEGORY_META[cat].label} (${items.length})`,
          items,
        }));
    }
    // BY_DATE
    const map = new Map<string, { sortMs: number | null; items: EvidenceFile[] }>();
    for (const ef of filteredFiles) {
      const fd = fileDates.get(ef.file_id);
      const dayKey = formatEvidenceDayKey(fd?.earliestIso, tz);
      const entry = map.get(dayKey) ?? { sortMs: fd?.earliestMs ?? null, items: [] };
      entry.items.push(ef);
      if (entry.sortMs === null && fd?.earliestMs !== null && fd?.earliestMs !== undefined) {
        entry.sortMs = fd.earliestMs;
      }
      map.set(dayKey, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => {
        if (a[1].sortMs === null) return 1;
        if (b[1].sortMs === null) return -1;
        return sortMode === "DATE_ASC" ? a[1].sortMs - b[1].sortMs : b[1].sortMs - a[1].sortMs;
      })
      .map(([title, data]) => ({
        key: title,
        title: `${title} (${data.items.length})`,
        items: data.items,
      }));
  }, [groupMode, filteredFiles, fileDates, tz, sortMode]);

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
    <div className="flex flex-col gap-4">
      {/* Local Browser-Only Privacy Toggle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck
            className={`h-4 w-4 shrink-0 ${localPrivacyMode ? "text-[#0B1F3B]" : "text-[#0B1F3B]"}`}
          />
          <div>
            <div className="text-xs font-semibold text-[#0B1F3B]">
              {localPrivacyMode
                ? "Local Browser-Only Scan ON (0 bytes sent to cloud DB)"
                : "Vault Intake Mode (Persists to local FastAPI / Neon DB)"}
            </div>
            <p className="text-[11.5px] text-[#223854]">
              SHA-256 locks <strong className="font-semibold text-[#0B1F3B]">post-intake byte integrity</strong>; pre-intake origin
              authenticity must still be corroborated via bank/telecom records and seizure custody.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={localPrivacyMode}
          onClick={() => onToggleLocalPrivacyMode(!localPrivacyMode)}
          className={`pressable inline-flex min-h-[38px] items-center gap-2 rounded-md border px-3 text-xs font-medium ${
            localPrivacyMode
              ? "border-[#0f172a]/30 bg-[#E5EEF6] text-[#0B1F3B]"
              : "border-[#94a3b8] bg-[#e9edf2] text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              localPrivacyMode ? "bg-[#0f172a]" : "bg-[#94a3b8]"
            }`}
          />
          {localPrivacyMode ? "Local Only: ON" : "Local Only: OFF"}
        </button>
      </div>

      {/* Drag-and-Drop Upload Zone */}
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
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-5 text-center transition-[border-color,background-color] duration-150 ${
          dragging
            ? "border-[#1a3e6f] bg-[#BFD3E6]"
            : "border-[#94a3b8] bg-[#F4F1EA] hover:border-[#1a3e6f]/60"
        }`}
      >
        <Upload
          className={`h-5 w-5 transition-transform duration-150 ${
            dragging ? "-translate-y-0.5 text-[#0B1F3B]" : "text-[#0B1F3B]"
          }`}
          strokeWidth={1.75}
        />
        <div className="text-sm font-semibold text-[#0B1F3B]">
          Add evidence file(s) to {localPrivacyMode ? "local RAM scanner" : "read-only vault"}
        </div>
        <p className="text-xs text-[#223854]">
          CSV, Excel (XLSX/XLS), TXT, PDF, JPG, PNG, WAV (~3.8 min cap), or MP4/MOV/WebM
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,.xls,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp4,.mov,.webm"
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
          className="pressable mt-1 inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-4 py-2 text-xs font-semibold text-[#ffffff] hover:bg-[#14325B] disabled:opacity-50"
        >
          {busy ? "Hashing & analyzing…" : "Choose evidence file(s)"}
        </button>

        {uploadError && (
          <div
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-1.5 text-xs font-medium text-[#991b1b]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" />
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
            className="rounded-lg border border-[#1a3e6f]/30 bg-[#F4F1EA] p-3.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#0B1F3B]">
              <span>Hashing &amp; scanning {pendingUploadName ?? "artifact"}…</span>
              <span className="font-mono text-[11px] text-[#0B1F3B]">
                {localPrivacyMode ? "Browser RAM · 0 Upload" : "SHA-256 + Triage"}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5EEF6]">
              <motion.div
                className="h-full w-full origin-left rounded-full bg-[#0B1F3B]"
                initial={{ scaleX: 0.08 }}
                animate={{ scaleX: 0.92 }}
                transition={{ duration: 0.65, ease: EASE_OUT }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Capability-gated Offline Whisper Speech Panel (local Python FSL only; hidden on Vercel) */}
      <LocalWhisperPanel />

      {/* Search, Grouping & Date Sort Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-3.5 py-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#455972]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search filename, ID, or SHA-256…"
            className="h-8 w-full rounded-md border border-[#BFD3E6] bg-[#E5EEF6] pl-8 pr-3 text-xs text-[#0B1F3B] placeholder:text-[#455972] focus:border-[#1a3e6f] focus:bg-[#F4F1EA] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by data type"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as DataCategoryId | "ALL")}
            className="h-8 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 text-xs text-[#0B1F3B]"
          >
            <option value="ALL">All Types</option>
            {(Object.keys(DATA_CATEGORY_META) as DataCategoryId[]).map((cat) => (
              <option key={cat} value={cat}>
                {DATA_CATEGORY_META[cat].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Group evidence"
            value={groupMode}
            onChange={(e) => setGroupMode(e.target.value as GroupMode)}
            className="h-8 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 text-xs text-[#0B1F3B]"
          >
            <option value="BY_TYPE">Group: Data Type</option>
            <option value="BY_DATE">Group: Event Date</option>
            <option value="FLAT">Group: None (Flat)</option>
          </select>

          <select
            aria-label="Sort evidence"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="h-8 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 text-xs text-[#0B1F3B]"
          >
            <option value="DATE_DESC">Date: Newest First</option>
            <option value="DATE_ASC">Date: Oldest First</option>
            <option value="FINDINGS_DESC">Most Alerts</option>
            <option value="NAME_ASC">Name: A–Z</option>
          </select>

          <button
            type="button"
            onClick={() => setTz((prev) => (prev === "IST" ? "UTC" : "IST"))}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-2.5 font-mono text-[11px] font-medium text-[#223854] hover:bg-[#E5EEF6]"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            {tz}
          </button>
        </div>
      </div>

      {/* Grouped Vault Sections */}
      {groupedSections.length === 0 || filteredFiles.length === 0 ? (
        <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-8 text-center text-xs text-[#455972]">
          No matching evidence files.
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groupedSections.map((section) => (
            <section key={section.key} className="flex flex-col gap-2.5">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[#455972]">
                {section.title}
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {section.items.map((ef) => {
                  const isLocalBlob = ef.vault_copy_path.startsWith("blob:");
                  const openHref = isLocalBlob
                    ? ef.vault_copy_path
                    : `/api/files/${encodeURIComponent(ef.file_id)}/raw`;
                  const fd = fileDates.get(ef.file_id);
                  const fc = findingCounts.get(ef.file_id);
                  return (
                    <div
                      key={ef.file_id}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {FILE_ICON[ef.source_type]}
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-[#455972]">
                                {humanizeFileType(ef.source_type)}
                              </div>
                              <div
                                className="truncate text-sm font-semibold text-[#0B1F3B]"
                                title={ef.original_name}
                              >
                                {ef.original_name}
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] font-medium text-[#0B1F3B]">
                            <Lock className="h-3 w-3 text-[#0B1F3B]" />
                            {isLocalBlob ? "RAM" : "Vault"}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#455972]">
                          <span className="tabular-nums">
                            {formatEvidenceDate(fd?.earliestIso, tz)}
                          </span>
                          {fd?.tzConfidence === "AMBIGUOUS" && (
                            <span className="rounded border border-[#1a3e6f]/25 bg-[#BFD3E6] px-1 text-[9.5px] font-semibold text-[#0B1F3B]">
                              TZ?
                            </span>
                          )}
                          {fc && fc.total > 0 && (
                            <span
                              className={`ml-auto rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                fc.alerts > 0
                                  ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                                  : "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]"
                              }`}
                            >
                              {fc.alerts > 0 ? `${fc.alerts} alerts` : `${fc.total} info`}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2.5 py-1.5 font-mono text-[10.5px] break-all text-[#223854] tabular-nums">
                          {ef.sha256_hash}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={openHref}
                          target="_blank"
                          rel="noreferrer"
                          className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#F4F1EA] px-3 text-xs font-medium text-[#0B1F3B] hover:bg-[#E5EEF6]"
                        >
                          Open file
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy(ef)}
                          className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3 text-xs font-medium text-[#223854] hover:bg-[#e9edf2] hover:text-[#0B1F3B]"
                        >
                          {copiedId === ef.file_id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#0B1F3B]" />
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
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
