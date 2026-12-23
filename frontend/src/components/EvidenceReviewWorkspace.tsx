"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  Search,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import type { CasePayload, ReviewDecision } from "@/lib/types";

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

function formatCategory(cat: string): string {
  return cat
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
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
  const [toolsOpen, setToolsOpen] = useState(false);
  const [fileViewMode, setFileViewMode] = useState<"LIST" | "TREE">("LIST");
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [entityQuery, setEntityQuery] = useState("");
  const [entityFilter, setEntityFilter] = useState<EntityType>("ALL");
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
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 sm:px-6">
      <input
        ref={uploadRef}
        type="file"
        multiple
        accept=".csv,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp3,.m4a,.ogg,.mp4,.mov,.webm"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void onUploadFiles(Array.from(e.target.files));
          }
          e.target.value = "";
        }}
      />

      {/* Single Clean Page 2 Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <BrandLogo className="h-6 w-6" tone="dark" />
            <span className="text-sm font-bold tracking-tight text-[#0B1F3B]">SakshyaTrace</span>
          </div>
          <span className="h-4 w-px bg-[#BFD3E6]" aria-hidden="true" />
          <span className="font-mono text-xs font-bold text-[#0B1F3B]">{data.case_id}</span>
          <button
            type="button"
            onClick={onBackToOverview}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#BFD3E6] px-3 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Case Overview</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => uploadRef.current?.click()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#0B1F3B] px-3.5 text-xs font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{busy ? "Uploading…" : "Upload Evidence"}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] px-3 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#E5EEF6]"
            >
              <span>Tools</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${toolsOpen ? "rotate-180" : ""}`}
              />
            </button>
            {toolsOpen && (
              <div className="absolute right-0 z-30 mt-1.5 flex w-44 flex-col gap-0.5 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] p-1">
                {(
                  [
                    ["MONEY_TRAIL", "Money Trail"],
                    ["GRAPH", "Link Graph"],
                    ["TIMELINE", `Timeline (${events.length})`],
                    ["AUDIT", `Report & Export (${reviews.length})`],
                  ] as const
                ).map(([tool, label]) => (
                  <button
                    key={tool}
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      onOpenTool(tool);
                    }}
                    className="w-full rounded px-3 py-2 text-left text-xs font-semibold text-[#0B1F3B] hover:bg-[#BFD3E6]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Three Balanced Columns: Files | Entities | Problems */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Column 1: Files (with compact List | Tree toggle) */}
        <section className="flex flex-col rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA]">
          <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-[#0B1F3B] px-4 py-3">
            <h2 className="text-sm font-bold text-[#0B1F3B]">Files ({files.length})</h2>
            <div
              role="group"
              aria-label="Files view mode"
              className="inline-flex overflow-hidden rounded border-[1.5px] border-[#0B1F3B] bg-[#E5EEF6] text-[11px] font-semibold"
            >
              <button
                type="button"
                aria-pressed={fileViewMode === "LIST"}
                onClick={() => setFileViewMode("LIST")}
                className={`px-2 py-0.5 transition-colors ${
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
                className={`border-l-[1.5px] border-[#0B1F3B] px-2 py-0.5 transition-colors ${
                  fileViewMode === "TREE"
                    ? "bg-[#0B1F3B] text-[#F4F1EA]"
                    : "text-[#0B1F3B] hover:bg-[#BFD3E6]"
                }`}
              >
                Tree
              </button>
            </div>
          </div>

          <div className="flex max-h-[560px] flex-col divide-y divide-[#BFD3E6] overflow-y-auto">
            {files.map((file) => {
              const fileFindings = findingsByFile.get(file.file_id) ?? [];
              const alerts = alertCountByFile.get(file.file_id) ?? 0;
              const isExpanded = expandedFileIds[file.file_id] ?? true;

              return (
                <div key={file.file_id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (fileViewMode === "TREE") toggleFileNode(file.file_id);
                      }}
                      className={`flex min-w-0 items-start gap-1.5 text-left ${
                        fileViewMode === "TREE" ? "cursor-pointer" : "cursor-default"
                      }`}
                    >
                      {fileViewMode === "TREE" && (
                        <span className="mt-0.5 shrink-0 text-[#0B1F3B]">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs font-bold text-[#0B1F3B]">
                          {file.original_name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#455972]">
                          {file.source_type || "Evidence"}
                          {fileViewMode === "TREE" && ` · ${fileFindings.length} linked`}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded border border-[#0B1F3B] bg-[#E5EEF6] px-1.5 py-0.5 text-[10px] font-semibold text-[#0B1F3B]">
                        <Lock className="h-2.5 w-2.5" />
                        Vault
                      </span>
                      {alerts > 0 && (
                        <span className="rounded border border-[#940400] bg-[#F9E6E5] px-1.5 py-0.5 text-[10px] font-bold text-[#940400]">
                          {alerts} {alerts === 1 ? "alert" : "alerts"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Nested Problems & Graph jump in Tree mode */}
                  {fileViewMode === "TREE" && isExpanded && (
                    <div className="mt-2.5 ml-2 flex flex-col gap-1.5 border-l-[1.5px] border-[#0B1F3B]/30 pl-3">
                      {fileFindings.length === 0 ? (
                        <p className="py-1 text-[11px] text-[#455972]">
                          No linked problems on this file.
                        </p>
                      ) : (
                        fileFindings.map((f) => (
                          <button
                            key={f.finding_id}
                            type="button"
                            onClick={() => onInspectProof(f.finding_id)}
                            className="flex w-full items-start justify-between gap-2 rounded border border-[#BFD3E6] bg-[#E5EEF6]/60 px-2.5 py-1.5 text-left text-[11px] text-[#0B1F3B] transition-colors hover:border-[#0B1F3B] hover:bg-[#BFD3E6]/70"
                          >
                            <span className="line-clamp-2 font-medium leading-snug">
                              {formatCategory(f.category)}
                            </span>
                            {f.is_alert && (
                              <span className="shrink-0 rounded border border-[#940400] bg-[#F9E6E5] px-1 py-0.5 text-[9px] font-bold text-[#940400]">
                                Alert
                              </span>
                            )}
                          </button>
                        ))
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenTool("GRAPH", file.original_name)}
                        className="mt-0.5 w-fit text-[11px] font-bold text-[#0B1F3B] underline underline-offset-2 hover:text-[#940400]"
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
        <section className="flex flex-col rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA]">
          <div className="border-b-[1.5px] border-[#0B1F3B] px-4 py-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0B1F3B]">
                Entities ({entities.length})
              </h2>
              <span className="font-mono text-[11px] text-[#455972]">
                {filteredEntities.length} shown
              </span>
            </div>
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#455972]" />
              <input
                type="text"
                value={entityQuery}
                onChange={(e) => setEntityQuery(e.target.value)}
                placeholder="Search party, UTR, file…"
                className="w-full rounded-md border-[1.5px] border-[#0B1F3B] bg-[#E5EEF6]/60 py-1.5 pr-2.5 pl-8 text-xs text-[#0B1F3B] placeholder:text-[#455972] focus:outline-none"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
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
                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    entityFilter === key
                      ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                      : "border-[#0B1F3B] bg-[#BFD3E6]/60 text-[#0B1F3B] hover:bg-[#BFD3E6]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex max-h-[468px] flex-col divide-y divide-[#BFD3E6] overflow-y-auto">
            {filteredEntities.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-medium text-[#0B1F3B]">
                    {item.label}
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[#455972]">
                    {item.type}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenTool("GRAPH", item.label)}
                    title={`Open ${item.label} in Link Graph`}
                    className="rounded border border-[#BFD3E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#0B1F3B] hover:border-[#0B1F3B] hover:bg-[#BFD3E6]"
                  >
                    Graph
                  </button>
                  <span className="rounded border border-[#0B1F3B] bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0B1F3B] tabular-nums">
                    {item.hits}
                  </span>
                </div>
              </div>
            ))}
            {filteredEntities.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-[#455972]">
                No matching entities.
              </div>
            )}
          </div>
        </section>

        {/* Column 3: Problems */}
        <section className="flex flex-col rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA]">
          <div className="flex items-center justify-between border-b-[1.5px] border-[#0B1F3B] px-4 py-3">
            <h2 className="text-sm font-bold text-[#0B1F3B]">
              Problems ({findings.length})
            </h2>
            <span className="font-mono text-[11px] text-[#455972]">
              {findings.filter((f) => reviewAction(f.finding_id)).length} reviewed
            </span>
          </div>

          <div className="flex max-h-[560px] flex-col divide-y divide-[#BFD3E6] overflow-y-auto">
            {findings.map((f) => {
              const action = reviewAction(f.finding_id);
              const isSaving = savingId === f.finding_id;
              return (
                <article key={f.finding_id} className="flex flex-col gap-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold leading-snug text-[#0B1F3B]">
                      {formatCategory(f.category)}
                    </h3>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                        action === "CONFIRMED"
                          ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                          : action === "REJECTED_FALSE_ALARM" || action === "DISMISSED_BENIGN"
                            ? "border-[#940400] bg-[#F9E6E5] text-[#940400]"
                            : f.is_alert
                              ? "border-[#940400] bg-[#F9E6E5] text-[#940400]"
                              : "border-[#0B1F3B] bg-[#E5EEF6] text-[#0B1F3B]"
                      }`}
                    >
                      {action
                        ? action === "CONFIRMED"
                          ? "Confirmed"
                          : action === "EDITED"
                            ? "Edited"
                            : action === "MARKED_INCONCLUSIVE"
                              ? "Inconclusive"
                              : "Rejected"
                        : f.is_alert
                          ? "Alert"
                          : "Review"}
                    </span>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-[#223854]">
                    {f.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      disabled={busy || isSaving}
                      onClick={() => void handleDecision(f.finding_id, "CONFIRMED")}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded border-[1.5px] border-[#0B1F3B] bg-[#0B1F3B] px-2.5 text-[11px] font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" />
                      Confirm
                    </button>
                    <button
                      type="button"
                      disabled={busy || isSaving}
                      onClick={() => void handleDecision(f.finding_id, "REJECTED_FALSE_ALARM")}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded border-[1.5px] border-[#940400] bg-[#F9E6E5] px-2.5 text-[11px] font-semibold text-[#940400] hover:bg-[#940400] hover:text-[#F4F1EA] disabled:opacity-50"
                    >
                      <X className="h-3 w-3" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectProof(f.finding_id)}
                      className="ml-auto inline-flex min-h-[30px] items-center text-[11px] font-bold text-[#0B1F3B] underline underline-offset-2 hover:text-[#940400]"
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

      {/* Progressive Disclosure: Collapsed Technical proof & SHA-256 drawer */}
      <section className="rounded-lg border-[1.5px] border-[#0B1F3B] bg-[#F4F1EA]">
        <button
          type="button"
          onClick={() => setProofDrawerOpen((v) => !v)}
          aria-expanded={proofDrawerOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-bold text-[#0B1F3B] hover:bg-[#E5EEF6]/60"
        >
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0B1F3B]" />
            <span>Technical proof &amp; SHA-256</span>
            <span className="font-mono font-normal text-[#455972]">
              ({files.length} hashes · {reviews.length} audit entries)
            </span>
          </span>
          {proofDrawerOpen ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>

        {proofDrawerOpen && (
          <div className="grid grid-cols-1 gap-5 border-t-[1.5px] border-[#0B1F3B] p-4 font-mono text-[11px] text-[#223854] lg:grid-cols-2">
            <div>
              <h3 className="mb-2 font-sans text-xs font-bold text-[#0B1F3B]">
                File SHA-256 Digests
              </h3>
              <div className="flex flex-col gap-2">
                {files.map((f) => (
                  <div
                    key={f.file_id}
                    className="rounded border border-[#BFD3E6] bg-[#E5EEF6]/60 p-2.5"
                  >
                    <div className="font-semibold text-[#0B1F3B]">{f.original_name}</div>
                    <div className="mt-0.5 break-all text-[#455972]">
                      {f.sha256_hash ?? "Pending hash"}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-sans text-xs font-bold text-[#0B1F3B]">
                Audit Review Chain ({data.audit_chain_valid ? "Valid" : "Tampered"})
              </h3>
              {reviews.length === 0 ? (
                <p className="text-[#455972]">
                  No review decisions recorded yet. Confirm or reject a problem above to append to
                  the chain.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {reviews.map((r, idx) => (
                    <div
                      key={`${r.finding_id}-${idx}`}
                      className="rounded border border-[#BFD3E6] bg-[#E5EEF6]/60 p-2.5"
                    >
                      <div className="font-semibold text-[#0B1F3B]">
                        {r.action} · {r.finding_id}
                      </div>
                      <div className="mt-0.5 text-[#455972]">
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
    </div>
  );
}
