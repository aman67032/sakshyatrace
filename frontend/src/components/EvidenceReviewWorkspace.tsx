"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileAudio,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Search,
  ShieldCheck,
  Upload,
  Video,
  X,
} from "lucide-react";
import type { CasePayload, ReviewDecision } from "@/lib/types";
import { humanizeFinding } from "@/lib/humanize";
import { StepFooterBar } from "@/components/StepFooterBar";

interface EvidenceReviewWorkspaceProps {
  data: CasePayload;
  busy: boolean;
  onBackToOverview: () => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  onReview: (
    findingId: string,
    action: "CONFIRMED" | "REJECTED_FALSE_ALARM",
    note?: string
  ) => Promise<void>;
  onInspectProof: (findingId: string) => void;
  onOpenTool: (
    tool: "MONEY_TRAIL" | "GRAPH" | "TIMELINE" | "AUDIT",
    graphFilter?: string
  ) => void;
}

type EntityType = "ALL" | "PARTY" | "PAYMENT" | "FILE";

interface EntityItem {
  id: string;
  label: string;
  type: Exclude<EntityType, "ALL">;
  hits: number;
}

function FileTypeIcon({ name }: { name: string }) {
  const lower = name.toLowerCase();
  if (
    lower.endsWith(".csv") ||
    lower.endsWith(".tsv") ||
    lower.endsWith(".xlsx") ||
    lower.endsWith(".xls") ||
    lower.endsWith(".ods")
  ) {
    return <FileSpreadsheet className="h-5 w-5 text-[#0B1F3B]" />;
  }
  if (lower.endsWith(".wav") || lower.endsWith(".mp3") || lower.endsWith(".m4a")) {
    return <FileAudio className="h-5 w-5 text-[#0B1F3B]" />;
  }
  if (lower.endsWith(".mp4") || lower.endsWith(".mov") || lower.endsWith(".webm")) {
    return <Video className="h-5 w-5 text-[#0B1F3B]" />;
  }
  if (
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".webp") ||
    lower.endsWith(".bmp")
  ) {
    return <ImageIcon className="h-5 w-5 text-[#0B1F3B]" />;
  }
  if (lower.includes("whatsapp") || lower.endsWith(".txt") || lower.endsWith(".eml")) {
    return <MessageSquare className="h-5 w-5 text-[#0B1F3B]" />;
  }
  return <FileText className="h-5 w-5 text-[#0B1F3B]" />;
}

export function EvidenceReviewWorkspace({
  data,
  busy,
  onBackToOverview,
  onUploadFiles,
  onReview,
  onInspectProof,
  onOpenTool,
}: EvidenceReviewWorkspaceProps) {
  const uploadRef = useRef<HTMLInputElement>(null);
  const [fileViewMode, setFileViewMode] = useState<"LIST" | "TREE">("LIST");
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [entityQuery, setEntityQuery] = useState("");
  const [entityFilter, setEntityFilter] = useState<EntityType>("ALL");
  const [problemFilter, setProblemFilter] = useState<"ALL" | "ALERTS" | "INFO">("ALL");
  const [proofDrawerOpen, setProofDrawerOpen] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const files = data.evidence_files ?? [];
  const events = data.events ?? [];
  const findings = data.findings ?? [];
  const reviews = data.reviews ?? [];

  const alertCountByFile = useMemo(() => {
    const map = new Map<string, number>();
    findings.forEach((f) => {
      if (!f.is_alert) return;
      const fid = f.evidence_pointers?.[0]?.file_id;
      if (fid) map.set(fid, (map.get(fid) ?? 0) + 1);
    });
    return map;
  }, [findings]);

  const findingsByFile = useMemo(() => {
    const map = new Map<string, typeof findings>();
    findings.forEach((f) => {
      const fid = f.evidence_pointers?.[0]?.file_id;
      if (!fid) return;
      const list = map.get(fid) ?? [];
      list.push(f);
      map.set(fid, list);
    });
    return map;
  }, [findings]);

  const toggleFileNode = (fileId: string) => {
    setExpandedFileIds((prev) => ({
      ...prev,
      [fileId]: !(prev[fileId] ?? true),
    }));
  };

  const entities: EntityItem[] = useMemo(() => {
    const counts = new Map<string, { type: Exclude<EntityType, "ALL">; hits: number }>();
    const add = (label: string | null | undefined, type: Exclude<EntityType, "ALL">) => {
      const val = label?.trim();
      if (!val || val.length < 2) return;
      const prev = counts.get(val);
      if (prev) prev.hits += 1;
      else counts.set(val, { type, hits: 1 });
    };

    events.forEach((ev) => {
      add(ev.actor_from, "PARTY");
      add(ev.actor_to, "PARTY");
      add(ev.utr_ref, "PAYMENT");
      if (ev.amount_inr != null) add(`₹${ev.amount_inr.toLocaleString("en-IN")}`, "PAYMENT");
    });
    files.forEach((f) => add(f.original_name, "FILE"));

    return Array.from(counts.entries())
      .map(([label, meta]) => ({ id: `${meta.type}:${label}`, label, ...meta }))
      .sort((a, b) => b.hits - a.hits);
  }, [events, files]);

  const maxHits = useMemo(
    () => Math.max(1, ...entities.map((e) => e.hits)),
    [entities]
  );

  const entityBreakdown = useMemo(() => {
    const party = entities.filter((e) => e.type === "PARTY").length;
    const payment = entities.filter((e) => e.type === "PAYMENT").length;
    const file = entities.filter((e) => e.type === "FILE").length;
    const total = Math.max(1, entities.length);
    return {
      partyPct: (party / total) * 100,
      paymentPct: (payment / total) * 100,
      filePct: (file / total) * 100,
    };
  }, [entities]);

  const filteredEntities = useMemo(() => {
    const q = entityQuery.trim().toLowerCase();
    return entities.filter((e) => {
      if (entityFilter !== "ALL" && e.type !== entityFilter) return false;
      if (q && !e.label.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entities, entityFilter, entityQuery]);

  const reviewAction = (findingId: string): ReviewDecision["action"] | undefined => {
    const f = findings.find((item) => item.finding_id === findingId);
    if (f?.review_decision?.action) return f.review_decision.action;
    return reviews.find((r) => r.finding_id === findingId)?.action;
  };

  const reviewedCount = useMemo(
    () => findings.filter((f) => reviewAction(f.finding_id)).length,
    [findings, reviews]
  );
  const alertTotal = useMemo(() => findings.filter((f) => f.is_alert).length, [findings]);
  const visibleFindings = useMemo(() => {
    if (problemFilter === "ALERTS") return findings.filter((f) => f.is_alert);
    if (problemFilter === "INFO") return findings.filter((f) => !f.is_alert);
    return findings;
  }, [findings, problemFilter]);
  const reviewPct = findings.length > 0 ? Math.round((reviewedCount / findings.length) * 100) : 0;

  const handleDecision = async (
    findingId: string,
    action: "CONFIRMED" | "REJECTED_FALSE_ALARM"
  ) => {
    setSavingId(findingId);
    try {
      await onReview(findingId, action);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-5 py-6 sm:px-8 sm:py-8">
      <input
        ref={uploadRef}
        type="file"
        multiple
        accept=".csv,.tsv,.xlsx,.xls,.ods,.txt,.pdf,.docx,.eml,.json,.jsonl,.xml,.zip,.jpg,.jpeg,.png,.webp,.bmp,.wav,.mp4,.mov,.webm"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void onUploadFiles(Array.from(e.target.files));
          }
          e.target.value = "";
        }}
      />

      {/* Compact action strip (no duplicate case ID / Back / Tools chrome) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-[#0B1F3B]">
            {reviewedCount} of {findings.length} reviewed ({reviewPct}%)
          </span>
          <div className="hidden h-2 w-28 overflow-hidden rounded-full border border-[#BFD3E6] bg-[#E5EEF6] sm:block">
            <div
              className="h-full bg-[#0B1F3B] transition-all duration-300"
              style={{ width: `${reviewPct}%` }}
            />
          </div>
          <span className="text-[11px] text-[#455972]">
            Confirm or reject each finding, then continue to the Link Graph.
          </span>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => uploadRef.current?.click()}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-3.5 text-xs font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B] disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{busy ? "Uploading…" : "Upload Evidence"}</span>
        </button>
      </div>

      {/* Three Spacious Balanced Columns (shaded #EAE4D7/70 containers, crisp #FFFFFF cards inside) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Column 1: Files */}
        <section className="flex flex-col rounded-xl border border-[#BFD3E6] bg-[#EAE4D7]/70 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-[#0B1F3B]">
              Files ({files.length})
            </h2>
            <div
              role="group"
              aria-label="Files view mode"
              className="inline-flex overflow-hidden rounded-md border border-[#BFD3E6] bg-[#F4F1EA] text-xs font-semibold"
            >
              <button
                type="button"
                aria-pressed={fileViewMode === "LIST"}
                onClick={() => setFileViewMode("LIST")}
                className={`px-3 py-1 transition-colors ${
                  fileViewMode === "LIST"
                    ? "bg-[#0B1F3B] text-[#F4F1EA]"
                    : "text-[#0B1F3B] hover:bg-[#BFD3E6]"
                }`}
              >
                List
              </button>
              <button
                type="button"
                aria-pressed={fileViewMode === "TREE"}
                onClick={() => setFileViewMode("TREE")}
                className={`border-l border-[#BFD3E6] px-3 py-1 transition-colors ${
                  fileViewMode === "TREE"
                    ? "bg-[#0B1F3B] text-[#F4F1EA]"
                    : "text-[#0B1F3B] hover:bg-[#BFD3E6]"
                }`}
              >
                Tree
              </button>
            </div>
          </div>

          <div className="flex max-h-[620px] flex-col gap-3 overflow-y-auto pr-1">
            {files.map((file) => {
              const fileFindings = findingsByFile.get(file.file_id) ?? [];
              const alerts = alertCountByFile.get(file.file_id) ?? 0;
              const isExpanded = expandedFileIds[file.file_id] ?? true;

              return (
                <div
                  key={file.file_id}
                  className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-4 transition-colors hover:border-[#0B1F3B]/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (fileViewMode === "TREE") toggleFileNode(file.file_id);
                      }}
                      className={`flex min-w-0 items-start gap-3 text-left ${
                        fileViewMode === "TREE" ? "cursor-pointer" : "cursor-default"
                      }`}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#BFD3E6] bg-[#BFD3E6]">
                        <FileTypeIcon name={file.original_name} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          {fileViewMode === "TREE" &&
                            (isExpanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-[#0B1F3B]" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-[#0B1F3B]" />
                            ))}
                          <span className="truncate font-mono text-xs font-bold text-[#0B1F3B]">
                            {file.original_name}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#455972]">
                          {file.source_type || "Evidence"}
                          {fileViewMode === "TREE" && ` · ${fileFindings.length} linked`}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 text-[11px] font-semibold text-[#0B1F3B]">
                        <Lock className="h-3 w-3" />
                        Vault
                      </span>
                      {alerts > 0 && (
                        <span className="rounded border border-[#940400]/45 bg-[#F9E6E5] px-2 py-0.5 text-[11px] font-bold text-[#940400]">
                          {alerts} {alerts === 1 ? "alert" : "alerts"}
                        </span>
                      )}
                    </div>
                  </div>

                  {fileViewMode === "TREE" && isExpanded && (
                    <div className="mt-3 ml-3 flex flex-col gap-2 border-l border-[#BFD3E6] pl-3.5">
                      {fileFindings.length === 0 ? (
                        <p className="py-1 text-xs text-[#455972]">
                          No linked problems on this file.
                        </p>
                      ) : (
                        fileFindings.map((f) => (
                          <button
                            key={f.finding_id}
                            type="button"
                            onClick={() => onInspectProof(f.finding_id)}
                            className="flex w-full items-center justify-between gap-2 rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-3 py-2 text-left text-xs font-semibold text-[#0B1F3B] hover:border-[#BFD3E6] hover:bg-[#BFD3E6]"
                          >
                            <span className="line-clamp-1">{humanizeFinding(f).title}</span>
                            {f.is_alert && (
                              <span className="shrink-0 rounded border border-[#940400]/45 bg-[#F9E6E5] px-1.5 py-0.5 text-[10px] font-bold text-[#940400]">
                                Alert
                              </span>
                            )}
                          </button>
                        ))
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenTool("GRAPH", file.original_name)}
                        className="mt-1 w-fit text-xs font-bold text-[#0B1F3B] underline underline-offset-2 hover:text-[#940400]"
                      >
                        Filter in Link Graph →
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Column 2: Entities */}
        <section className="flex flex-col rounded-xl border border-[#BFD3E6] bg-[#EAE4D7]/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-[#0B1F3B]">
              Entities ({entities.length})
            </h2>
            <span className="font-mono text-xs font-medium text-[#223854]">
              {filteredEntities.length} shown
            </span>
          </div>

          {/* Visual entity breakdown bar */}
          <div
            className="mb-4 flex h-2.5 w-full overflow-hidden rounded-full border border-[#BFD3E6] bg-[#F4F1EA]"
            aria-label="Entity type distribution"
          >
            <div style={{ width: `${entityBreakdown.partyPct}%` }} className="bg-[#0B1F3B]" title="Parties" />
            <div style={{ width: `${entityBreakdown.paymentPct}%` }} className="bg-[#940400]" title="Bank / UPI" />
            <div style={{ width: `${entityBreakdown.filePct}%` }} className="bg-[#BFD3E6]" title="Files" />
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#455972]" />
            <input
              type="text"
              value={entityQuery}
              onChange={(e) => setEntityQuery(e.target.value)}
              placeholder="Search party, UTR, file…"
              className="w-full rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] py-2 pr-3 pl-10 text-xs text-[#0B1F3B] placeholder:text-[#455972] focus:outline-none"
            />
          </div>

          <div className="mb-4 flex flex-wrap gap-2">
            {(
              [
                ["ALL", "All"],
                ["PARTY", "Parties"],
                ["PAYMENT", "Bank / UPI"],
                ["FILE", "Files"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEntityFilter(key)}
                className={`rounded-md border-[1.5px] px-3 py-1 text-xs font-semibold transition-colors ${
                  entityFilter === key
                    ? "border-[#BFD3E6] bg-[#0B1F3B] text-[#F4F1EA]"
                    : "border-[#BFD3E6] bg-[#BFD3E6] text-[#0B1F3B] hover:bg-[#E5EEF6]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex max-h-[480px] flex-col gap-3 overflow-y-auto pr-1">
            {filteredEntities.map((item) => {
              const barPct = Math.max(8, Math.round((item.hits / maxHits) * 100));
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-4 transition-colors hover:border-[#0B1F3B]/40"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-bold text-[#0B1F3B]">
                        {item.label}
                      </div>
                      <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#455972]">
                        {item.type}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenTool("GRAPH", item.label)}
                        className="rounded-md border border-[#BFD3E6] bg-[#BFD3E6] px-2.5 py-1 text-xs font-semibold text-[#0B1F3B] hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
                      >
                        Graph
                      </button>
                      <span className="rounded-md border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-1 font-mono text-xs font-bold text-[#0B1F3B] tabular-nums">
                        {item.hits}
                      </span>
                    </div>
                  </div>
                  {/* Visual activity frequency bar */}
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5EEF6]">
                    <div
                      className={`h-full rounded-full ${
                        item.type === "PAYMENT" ? "bg-[#940400]" : "bg-[#0B1F3B]"
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {filteredEntities.length === 0 && (
              <div className="rounded-lg border border-dashed border-[#BFD3E6] bg-[#F4F1EA] px-4 py-10 text-center text-sm text-[#455972]">
                No matching entities.
              </div>
            )}
          </div>
        </section>

        {/* Column 3: Problems */}
        <section className="flex flex-col rounded-xl border border-[#BFD3E6] bg-[#EAE4D7]/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-[#0B1F3B]">
              Problems ({visibleFindings.length}/{findings.length})
            </h2>
            <span className="font-mono text-xs font-medium text-[#223854]">
              {reviewedCount} reviewed
            </span>
          </div>

          {findings.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(
                [
                  ["ALL", `All (${findings.length})`],
                  ["ALERTS", `Alerts (${alertTotal})`],
                  ["INFO", `Summaries (${findings.length - alertTotal})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProblemFilter(key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    problemFilter === key
                      ? key === "ALERTS"
                        ? "border-[#940400] bg-[#940400] text-[#F4F1EA]"
                        : "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                      : "border-[#BFD3E6] bg-[#FFFFFF] text-[#0B1F3B] hover:bg-[#E5EEF6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="flex max-h-[620px] flex-col gap-3.5 overflow-y-auto pr-1">
            {visibleFindings.map((f) => {
              const action = reviewAction(f.finding_id);
              const isSaving = savingId === f.finding_id;
              const isAlert = f.is_alert && !action;
              return (
                <article
                  key={f.finding_id}
                  className={`flex flex-col gap-3 rounded-lg border border-[#BFD3E6] border-l-[5px] bg-[#FFFFFF] p-4 sm:p-5 ${
                    action === "CONFIRMED"
                      ? "border-l-[#0F766E]"
                      : isAlert || action === "REJECTED_FALSE_ALARM"
                        ? "border-l-[#940400]"
                        : "border-l-[#BFD3E6]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <h3 className="text-[13px] font-bold leading-snug text-[#0B1F3B]">
                      {humanizeFinding(f).title}
                    </h3>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                        action === "CONFIRMED"
                          ? "border-[#0F766E]/40 bg-[#ecfdf5] text-[#0F766E]"
                          : action === "REJECTED_FALSE_ALARM" || action === "DISMISSED_BENIGN"
                            ? "border-[#940400]/45 bg-[#F9E6E5] text-[#940400]"
                            : f.is_alert
                              ? "border-[#940400]/45 bg-[#F9E6E5] text-[#940400]"
                              : "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]"
                      }`}
                    >
                      {action
                        ? action === "CONFIRMED"
                          ? "✓ Confirmed"
                          : action === "EDITED"
                            ? "Edited"
                            : action === "MARKED_INCONCLUSIVE"
                              ? "Inconclusive"
                              : "✕ Rejected"
                        : f.is_alert
                          ? "Alert"
                          : "Review"}
                    </span>
                  </div>

                  <p className="line-clamp-3 text-xs leading-relaxed text-[#223854]">
                    {f.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy || isSaving}
                      onClick={() => void handleDecision(f.finding_id, "CONFIRMED")}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-3.5 text-xs font-semibold disabled:opacity-50 ${
                        action === "CONFIRMED"
                          ? "border-[#0F766E] bg-[#0F766E] text-[#F4F1EA]"
                          : "border-[#BFD3E6] bg-[#0B1F3B] text-[#F4F1EA] hover:bg-[#14325B]"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {isSaving ? "Saving…" : action === "CONFIRMED" ? "Confirmed" : "Confirm"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || isSaving}
                      onClick={() => void handleDecision(f.finding_id, "REJECTED_FALSE_ALARM")}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-3.5 text-xs font-semibold disabled:opacity-50 ${
                        action === "REJECTED_FALSE_ALARM"
                          ? "border-[#940400] bg-[#940400] text-[#F4F1EA]"
                          : "border-[#940400]/45 bg-[#F9E6E5] text-[#940400] hover:bg-[#940400] hover:text-[#F4F1EA]"
                      }`}
                    >
                      <X className="h-3.5 w-3.5" />
                      {isSaving ? "Saving…" : action === "REJECTED_FALSE_ALARM" ? "Rejected" : "Reject"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectProof(f.finding_id)}
                      className="ml-auto inline-flex min-h-[38px] items-center text-xs font-bold text-[#0B1F3B] underline underline-offset-2 hover:text-[#940400]"
                    >
                      Inspect proof →
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      {/* Collapsed Technical proof & SHA-256 drawer */}
      <section className="rounded-xl border border-[#BFD3E6] bg-[#F4F1EA]">
        <button
          type="button"
          onClick={() => setProofDrawerOpen((v) => !v)}
          aria-expanded={proofDrawerOpen}
          className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-bold text-[#0B1F3B] hover:bg-[#BFD3E6]/40"
        >
          <span className="inline-flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#0B1F3B]" />
            <span>Technical proof &amp; SHA-256</span>
            <span className="font-mono text-xs font-normal text-[#455972]">
              ({files.length} hashes · {reviews.length} audit entries)
            </span>
          </span>
          {proofDrawerOpen ? (
            <ChevronDown className="h-5 w-5" />
          ) : (
            <ChevronRight className="h-5 w-5" />
          )}
        </button>

        {proofDrawerOpen && (
          <div className="grid grid-cols-1 gap-5 border-t border-[#BFD3E6] p-5 font-mono text-xs text-[#223854] lg:grid-cols-2">
            <div>
              <h3 className="mb-3 font-sans text-sm font-bold text-[#0B1F3B]">
                File SHA-256 Digests
              </h3>
              <div className="flex flex-col gap-2.5">
                {files.map((f) => (
                  <div
                    key={f.file_id}
                    className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-3"
                  >
                    <div className="font-semibold text-[#0B1F3B]">{f.original_name}</div>
                    <div className="mt-1 break-all text-[#455972]">
                      {f.sha256_hash ?? "Pending hash"}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-3 font-sans text-sm font-bold text-[#0B1F3B]">
                Audit Review Chain ({data.audit_chain_valid ? "Valid" : "Tampered"})
              </h3>
              {reviews.length === 0 ? (
                <p className="text-[#455972]">
                  No review decisions recorded yet. Confirm or reject a problem above to append to
                  the chain.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {reviews.map((r, idx) => (
                    <div
                      key={`${r.finding_id}-${idx}`}
                      className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-3"
                    >
                      <div className="font-semibold text-[#0B1F3B]">
                        {r.action} · {r.finding_id}
                      </div>
                      <div className="mt-1 text-[#455972]">
                        {r.reviewer_id} · {r.note || "No note"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <StepFooterBar
        prevLabel="1. Brief"
        onPrev={onBackToOverview}
        statusNote={`${reviewedCount}/${findings.length} reviewed`}
        nextLabel="Next: 3. Link Graph"
        onNext={() => onOpenTool("GRAPH")}
      />
    </div>
  );
}
