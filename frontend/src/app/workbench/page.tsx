"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2, ChevronDown, ShieldAlert, ShieldCheck, UserCheck } from "lucide-react";
import type { CasePayload, ReviewDecision } from "@/lib/types";
import { EASE_OUT } from "@/lib/motion";
import { scanArtifactBatch, sha256Bytes, type BankLedgerEntry, type RawArtifactInput } from "@/lib/forensicScanner";
import { EvidenceBoardView } from "@/components/EvidenceBoardView";
import { CaseStoryOverview } from "@/components/CaseStoryOverview";
import { EvidenceReviewWorkspace } from "@/components/EvidenceReviewWorkspace";
import { StepFooterBar } from "@/components/StepFooterBar";
import { CalmWorkbenchTriage } from "@/components/CalmWorkbenchTriage";
import { MoneyTrailView } from "@/components/MoneyTrailView";
import { FullTimelineView } from "@/components/FullTimelineView";
import { FilesVaultTwoCol } from "@/components/FilesVaultTwoCol";
import { AuditReportView } from "@/components/AuditReportView";
import { AiIntelligenceGraphView } from "@/components/AiIntelligenceGraphView";
import { WorkbenchQuickGuide } from "@/components/WorkbenchQuickGuide";
import { PageStageShowDemo } from "@/components/PageStageShowDemo";

type TopTab = "BOARD" | "ISSUES" | "MONEY_TRAIL" | "GRAPH" | "TIMELINE" | "FILES" | "AUDIT";

export default function WorkbenchPage() {
  const prefersReducedMotion = useReducedMotion();
  const [data, setData] = useState<CasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TopTab>("BOARD");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [reviewerId, setReviewerId] = useState("IO_ANALYST_01");
  const [editingBadge, setEditingBadge] = useState(false);
  const [localPrivacyMode, setLocalPrivacyMode] = useState(false);
  const [localFindingIds, setLocalFindingIds] = useState<Set<string>>(new Set());
  const localObjectUrlsRef = useRef<string[]>([]);
  const localRawInputsRef = useRef<RawArtifactInput[]>([]);
  const [newlyUnlockedIds, setNewlyUnlockedIds] = useState<Set<string>>(new Set());
  const [lastUploadedName, setLastUploadedName] = useState<string | null>(null);
  const [inspectFindingId, setInspectFindingId] = useState<string | undefined>(undefined);
  const [graphFilter, setGraphFilter] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      for (const u of localObjectUrlsRef.current) URL.revokeObjectURL(u);
      localObjectUrlsRef.current = [];
    };
  }, []);
  const [authRequired, setAuthRequired] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"create_case" | "unlock_case">("create_case");
  const [caseInput, setCaseInput] = useState("FIR-2026-01");
  const [caseTitleInput, setCaseTitleInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");

  const rerunDialogRef = useRef<HTMLDialogElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabBtnRefs = useRef<Record<TopTab, HTMLButtonElement | null>>({
    BOARD: null,
    ISSUES: null,
    MONEY_TRAIL: null,
    GRAPH: null,
    TIMELINE: null,
    FILES: null,
    AUDIT: null,
  });

  // Auto-dismiss transient toast notifications cleanly without blocking UI
  useEffect(() => {
    if (!statusMessage || statusMessage.endsWith("…")) return;
    const t = setTimeout(() => setStatusMessage(""), 2800);
    return () => clearTimeout(t);
  }, [statusMessage]);

  // Close Tools dropdown when clicking outside
  useEffect(() => {
    if (!toolsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [toolsOpen]);

  // Let the global navbar "Back" button step cleanly backwards: Report -> Link Graph -> Evidence -> Brief
  useEffect(() => {
    const onGlobalBack = (e: Event) => {
      if (!data) return;
      if (activeTab === "AUDIT") {
        e.preventDefault();
        setActiveTab("GRAPH");
      } else if (
        activeTab === "GRAPH" ||
        activeTab === "MONEY_TRAIL" ||
        activeTab === "TIMELINE" ||
        activeTab === "ISSUES"
      ) {
        e.preventDefault();
        setActiveTab("FILES");
      } else if (activeTab === "FILES") {
        e.preventDefault();
        setActiveTab("BOARD");
      }
    };
    window.addEventListener("sakshya:back", onGlobalBack);
    return () => window.removeEventListener("sakshya:back", onGlobalBack);
  }, [activeTab, data]);

  const syncTabIndicator = useCallback(() => {
    const nav = navRef.current;
    const pill = indicatorRef.current;
    const isStepTab =
      activeTab === "BOARD" || activeTab === "FILES" || activeTab === "GRAPH" || activeTab === "AUDIT";
    const btn = isStepTab ? tabBtnRefs.current[activeTab] : null;
    if (!nav || !pill || !btn) {
      if (pill) pill.style.opacity = "0";
      return;
    }
    pill.style.width = `${btn.offsetWidth}px`;
    pill.style.height = `${btn.offsetHeight}px`;
    pill.style.transform = `translate3d(${btn.offsetLeft}px, ${btn.offsetTop}px, 0)`;
    pill.style.opacity = "1";
  }, [activeTab]);

  useLayoutEffect(() => {
    syncTabIndicator();
  }, [syncTabIndicator, data]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncTabIndicator());
    ro.observe(nav);
    return () => ro.disconnect();
  }, [syncTabIndicator]);

  const loadCase = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/case", { cache: "no-store" });
      if (res.status === 401) {
        setAuthRequired(true);
        setData(null);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: CasePayload = await res.json();
      setAuthRequired(false);
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load case data.");
    } finally {
      setLoading(false);
    }
  }, []);

  const startSession = async (
    mode: "create_case" | "unlock_case" | "story_sandbox" | "sandbox"
  ) => {
    setAuthBusy(true);
    setAuthError(null);
    setNewlyUnlockedIds(new Set());
    setLastUploadedName(null);
    localRawInputsRef.current = [];
    try {
      const payload =
        mode === "create_case"
          ? {
              mode: "create_case",
              caseId: caseInput,
              title: caseTitleInput,
              passcode: tokenInput,
              reviewerId,
            }
          : mode === "unlock_case"
            ? { mode: "unlock_case", caseId: caseInput, passcode: tokenInput }
            : mode === "story_sandbox"
              ? { mode: "story_sandbox", caseId: caseInput || "CASE-STORY-001" }
              : { mode: "sandbox" };

      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
      setActiveTab("BOARD");
      await loadCase();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const lockSession = async () => {
    await fetch("/api/auth/session", { method: "DELETE" }).catch(() => {});
    setData(null);
    setNewlyUnlockedIds(new Set());
    setLastUploadedName(null);
    localRawInputsRef.current = [];
    setAuthRequired(true);
  };

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  const executeReanalyze = async () => {
    rerunDialogRef.current?.close();
    setBusy(true);
    setError(null);
    setStatusMessage("Re-running analysis…");
    try {
      const res = await fetch("/api/case/reanalyze", {
        method: "POST",
        headers: { "x-confirm-reset": "true" },
      });
      if (!res.ok) throw new Error(`Re-run failed (HTTP ${res.status})`);
      const json: CasePayload = await res.json();
      setData(json);
      setStatusMessage("Analysis refreshed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Re-analysis failed.");
      setStatusMessage("");
    } finally {
      setBusy(false);
    }
  };

  const handleRerunClick = () => {
    if (data && data.reviews.length > 0) {
      rerunDialogRef.current?.showModal();
    } else {
      executeReanalyze();
    }
  };

  const handleUploadFiles = async (filesToUpload: File[]) => {
    setBusy(true);
    setError(null);
    setStatusMessage(
      localPrivacyMode
        ? "Scanning locally in browser RAM (0 bytes uploaded)…"
        : "Vaulting and analyzing file(s)…"
    );
    const prevFindingIds = new Set((data?.findings ?? []).map((f) => f.finding_id));
    try {
      if (localPrivacyMode && data) {
        const rawInputs = await Promise.all(
          filesToUpload.map(async (f) => {
            const objectUrl = URL.createObjectURL(f);
            localObjectUrlsRef.current.push(objectUrl);
            return {
              name: f.name,
              bytes: new Uint8Array(await f.arrayBuffer()),
              objectUrl,
            };
          })
        );
        localRawInputsRef.current = [...localRawInputsRef.current, ...rawInputs];

        const serverBank = new Map<string, BankLedgerEntry>();
        const serverFiles = data.evidence_files.filter((f) => !localFindingIds.has(`FILE:${f.file_id}`));
        const fileMap = new Map(serverFiles.map((f) => [f.file_id, f]));
        for (const ev of data.events) {
          if (ev.source_type === "BANK_CSV" && ev.utr_ref && typeof ev.amount_inr === "number") {
            const bf = fileMap.get(ev.file_id);
            if (!bf) continue;
            serverBank.set(ev.utr_ref.toUpperCase(), {
              utr: ev.utr_ref.toUpperCase(),
              amountInr: ev.amount_inr,
              fileId: bf.file_id,
              fileName: bf.original_name,
              sha256: bf.sha256_hash,
              locator: ev.source_locator,
              rawExcerpt: ev.raw_excerpt,
            });
          }
        }

        const batch = await scanArtifactBatch(localRawInputsRef.current, serverBank);
        const newIds = new Set(localFindingIds);
        batch.findings.forEach((f) => newIds.add(f.finding_id));
        batch.files.forEach((f) => newIds.add(`FILE:${f.file_id}`));
        setLocalFindingIds(newIds);

        const baseFiles = data.evidence_files.filter((f) => !localFindingIds.has(`FILE:${f.file_id}`));
        const baseEvents = data.events.filter((e) => !localFindingIds.has(`FILE:${e.file_id}`));
        const baseFindings = data.findings.filter((f) => !localFindingIds.has(f.finding_id));

        const nextFiles = [...baseFiles, ...batch.files];
        const nextEvents = [...baseEvents, ...batch.events];
        const nextFindings = [...batch.findings, ...baseFindings];
        const alertsCount = nextFindings.filter((f) => f.is_alert).length;
        const unlocked = new Set(
          nextFindings
            .map((f) => f.finding_id)
            .filter((id) => !prevFindingIds.has(id))
        );
        setNewlyUnlockedIds(unlocked);
        setLastUploadedName(filesToUpload[filesToUpload.length - 1]?.name ?? null);

        setData({
          ...data,
          evidence_files: nextFiles,
          events: nextEvents,
          findings: nextFindings,
          metrics: {
            ...data.metrics,
            files_count: nextFiles.length,
            events_count: nextEvents.length,
            findings_count: nextFindings.length,
            alerts_count: alertsCount,
            controls_count: nextFindings.length - alertsCount,
          },
        });
        setStatusMessage(`Scanned ${batch.files.length} file(s) locally (0 cloud bytes).`);
        return;
      }

      let latestJson: CasePayload | null = null;
      for (const file of filesToUpload) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/case/upload", { method: "POST", body: fd });
        if (!res.ok) {
          const msg = await res.text();
          throw new Error(msg || `HTTP ${res.status}`);
        }
        latestJson = await res.json();
      }
      if (latestJson) {
        setData(latestJson);
        const unlocked = new Set(
          latestJson.findings
            .map((f) => f.finding_id)
            .filter((id) => !prevFindingIds.has(id))
        );
        setNewlyUnlockedIds(unlocked);
        setLastUploadedName(filesToUpload[filesToUpload.length - 1]?.name ?? null);
      }
      setStatusMessage("File(s) added and correlated across case.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setStatusMessage("");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReview = async (
    findingId: string,
    action: ReviewDecision["action"],
    note: string
  ) => {
    setStatusMessage("Saving decision…");
    if (localFindingIds.has(findingId) && data) {
      const prevHash =
        data.reviews.length > 0
          ? data.reviews[data.reviews.length - 1].entry_hash
          : "GENESIS_00000000";
      const decidedAt = new Date().toISOString();
      const idSeed = await sha256Bytes(new TextEncoder().encode(`${findingId}:${decidedAt}`));
      const decisionId = `DEC-${idSeed.slice(0, 10)}`;
      const cleanNote = note.trim() || `${action} (Local Zero-PII Session)`;
      const badge = reviewerId.trim() || "IO_ANALYST_01";
      const entryHash = await sha256Bytes(
        new TextEncoder().encode(
          `${decisionId}|${findingId}|${badge}|${action}|${cleanNote}|${decidedAt}|${prevHash}`
        )
      );
      const dec: ReviewDecision = {
        decision_id: decisionId,
        finding_id: findingId,
        reviewer_id: badge,
        action,
        note: cleanNote,
        decided_at_utc: decidedAt,
        prev_hash: prevHash,
        entry_hash: entryHash,
      };
      const nextFindings = data.findings.map((f) =>
        f.finding_id === findingId ? { ...f, review_decision: dec } : f
      );
      const nextReviews = [...data.reviews, dec];
      const reviewedCount = nextFindings.filter((f) => f.review_decision).length;
      setData({
        ...data,
        findings: nextFindings,
        reviews: nextReviews,
        metrics: { ...data.metrics, reviewed_count: reviewedCount },
      });
      setStatusMessage("Decision chained locally in browser RAM.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/findings/${encodeURIComponent(findingId)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewer_id: reviewerId.trim() || "IO_ANALYST_01",
          action,
          note,
        }),
      });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as { detail?: string };
          if (errJson?.detail) detail = errJson.detail;
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(`Could not save review (${detail})`);
      }
      const saved = (await res.json()) as {
        decision: ReviewDecision;
        audit_chain_valid: boolean;
        reviews: ReviewDecision[];
      };
      setData((prev) => {
        if (!prev) return prev;
        const nextFindings = prev.findings.map((f) =>
          f.finding_id === findingId ? { ...f, review_decision: saved.decision } : f
        );
        const reviewedCount = nextFindings.filter((f) => f.review_decision).length;
        return {
          ...prev,
          findings: nextFindings,
          reviews: saved.reviews ?? prev.reviews,
          audit_chain_valid: saved.audit_chain_valid ?? prev.audit_chain_valid,
          metrics: { ...prev.metrics, reviewed_count: reviewedCount },
        };
      });
      setStatusMessage("Decision saved & sealed in SHA-256 chain.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save review decision.");
      setStatusMessage("");
    } finally {
      setBusy(false);
    }
    setStatusMessage("Decision saved to SHA-256 chain.");
  };

  const isToolTabActive =
    activeTab === "MONEY_TRAIL" || activeTab === "GRAPH" || activeTab === "TIMELINE";

  return (
    <div className="min-h-[100dvh] bg-[#F4F1EA] text-[#0B1F3B]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#0B1F3B] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#F4F1EA]"
      >
        Skip to content
      </a>

      {/* Workbench sub-bar */}
      {data && (
      <header className="border-b-[1.5px] border-[#0B1F3B] bg-[#F4F1EA] lg:sticky lg:top-0 lg:z-30">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 lg:px-6">
          {/* Left: Case Context + Chain Status */}
          <div className="flex flex-wrap items-center gap-2">
            {data ? (
              <>
                <span className="font-mono text-xs font-semibold tracking-tight text-[#0B1F3B]">
                  {data.case_id}
                </span>
                <button
                  type="button"
                  onClick={lockSession}
                  className="pressable min-h-[34px] rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 text-xs font-medium text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                >
                  Switch Case
                </button>
                <button
                  type="button"
                  onClick={() => setLocalPrivacyMode((v) => !v)}
                  title="Scan new files locally in browser RAM without uploading bytes to server"
                  className={`pressable min-h-[34px] rounded-md border px-2.5 text-xs font-medium ${
                    localPrivacyMode
                      ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                      : "border-[#BFD3E6] bg-[#F4F1EA] text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                  }`}
                >
                  {localPrivacyMode ? "Zero-PII Local: ON" : "Zero-PII Local: OFF"}
                </button>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                    data.audit_chain_valid
                      ? "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]"
                      : "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                  }`}
                >
                  {data.audit_chain_valid ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0B1F3B]" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 text-[#991b1b]" />
                  )}
                  {data.audit_chain_valid ? "Chain valid" : "Chain tampered"}
                </span>
              </>
            ) : (
              <span className="font-mono text-xs font-semibold text-[#455972]">
                Workbench
              </span>
            )}
          </div>

          {/* Center: 3-Step Strip + Compact Tools Dropdown */}
          <div className="flex flex-wrap items-center gap-2">
            <nav
              ref={navRef}
              aria-label="Workbench steps"
              className="relative flex flex-wrap items-center gap-1 rounded-md border border-[#BFD3E6] bg-[#ECE8DF] p-1"
            >
              <span
                ref={indicatorRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 rounded-[4px] bg-[#0B1F3B] opacity-0 transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
              />
              {(
                [
                  ["BOARD", "1. Brief"],
                  ["FILES", `2. Evidence${data ? ` (${data.metrics.files_count})` : ""}`],
                  ["GRAPH", "3. Link Graph"],
                  ["AUDIT", `4. Report${data ? ` (${data.reviews.length})` : ""}`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  ref={(el) => {
                    tabBtnRefs.current[key] = el;
                  }}
                  type="button"
                  aria-current={activeTab === key ? "page" : undefined}
                  onClick={() => setActiveTab(key)}
                  className={`pressable relative z-10 min-h-[36px] rounded-[4px] px-3 py-1 text-xs font-semibold whitespace-nowrap sm:min-h-[30px] ${
                    activeTab === key
                      ? "text-[#F4F1EA]"
                      : "text-[#223854] hover:text-[#0B1F3B]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            {/* Quiet inline secondary views (always visible, lighter weight than primary 4 steps) */}
            <div className="flex flex-wrap items-center gap-1 border-l border-[#BFD3E6] pl-2.5">
              {(
                [
                  ["MONEY_TRAIL", "Money Trail"],
                  ["TIMELINE", `Timeline${data ? ` (${data.metrics.events_count})` : ""}`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  ref={(el) => {
                    tabBtnRefs.current[key] = el;
                  }}
                  type="button"
                  aria-current={activeTab === key ? "page" : undefined}
                  onClick={() => setActiveTab(key)}
                  className={`pressable min-h-[30px] rounded px-2 py-1 text-[11.5px] whitespace-nowrap transition-colors ${
                    activeTab === key
                      ? "bg-[#BFD3E6] font-semibold text-[#0B1F3B]"
                      : "font-medium text-[#455972] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Right: Badge, Guide */}
          <div className="flex flex-wrap items-center gap-2">
            {editingBadge ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditingBadge(false);
                }}
                className="flex items-center gap-1"
              >
                <label htmlFor="header-badge-input" className="sr-only">
                  Reviewer badge ID
                </label>
                <input
                  id="header-badge-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={reviewerId}
                  onChange={(e) => setReviewerId(e.target.value)}
                  className="w-32 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2 py-1 font-mono text-xs text-[#0B1F3B]"
                />
                <button
                  type="submit"
                  className="pressable min-h-[32px] rounded-md bg-[#0B1F3B] px-2.5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B]"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setEditingBadge(true)}
                title="Change reviewer badge ID"
                className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-2.5 text-xs font-medium text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
              >
                <UserCheck className="h-3.5 w-3.5 text-[#0B1F3B]" />
                <span className="font-mono">{reviewerId}</span>
              </button>
            )}

            <WorkbenchQuickGuide />
          </div>
        </div>
      </header>
      )}

      {/* Destructive Confirmation Dialog */}
      <dialog
        ref={rerunDialogRef}
        aria-labelledby="rerun-dialog-title"
        className="dialog-material contain-scroll m-auto max-w-md rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-5 text-[#0B1F3B]"
      >
        <h2 id="rerun-dialog-title" className="text-sm font-semibold text-[#0B1F3B]">
          Re-run analysis on {data?.case_id ?? "this case"}?
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#223854]">
          Re-running rebuilds the vault and clears{" "}
          <span className="font-mono font-semibold text-[#0B1F3B]">
            {data?.reviews.length ?? 0}
          </span>{" "}
          recorded verification {(data?.reviews.length ?? 0) === 1 ? "decision" : "decisions"}.
          Download the JSON dossier first if you want a backup.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => rerunDialogRef.current?.close()}
            className="pressable min-h-[38px] rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3.5 text-xs font-medium text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={executeReanalyze}
            className="pressable min-h-[38px] rounded-md bg-[#991b1b] px-3.5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#7f1d1d]"
          >
            Re-run analysis
          </button>
        </div>
      </dialog>

      {/* Main Content */}
      <main id="main-content" className="mx-auto max-w-[1360px] p-4 lg:p-6">
        {authRequired && !loading && (
          <div className="mx-auto grid max-w-4xl grid-cols-1 overflow-hidden rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] md:grid-cols-[0.88fr_1.12fr]">
            {/* Left Archival Dossier Illustration Panel */}
            <div className="flex flex-col justify-between gap-4 border-b border-[#BFD3E6] bg-[#E5EEF6] p-5 md:border-r md:border-b-0">
              <img
                src="/illustrations/workbench-vault-gate.jpg"
                alt="Editorial illustration of a sealed evidence dossier with drafting dividers, audio waveform, and entity ledger"
                className="aspect-[4/3] w-full rounded-md border border-[#BFD3E6] object-cover"
              />
              <p className="font-mono text-[11px] leading-relaxed text-[#455972]">
                SHA-256 read-only vault · HMAC-SHA256 session · BSA Sec. 63(4) draft ready
              </p>
            </div>

            {/* Right Authentication & Sandbox Panel */}
            <div className="flex flex-col justify-between">
              <div className="border-b border-[#BFD3E6] p-6">
                <h1 className="text-lg font-bold tracking-tight text-[#0B1F3B]">
                  Case Evidence Vault
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                  Create a new case with your own Case ID &amp; passcode to build an investigation step by step, or unlock an existing vault.
                </p>

                <div
                  role="tablist"
                  aria-label="Case access mode"
                  className="mt-4 inline-flex rounded-md border border-[#BFD3E6] bg-[#ECE8DF] p-0.5 text-xs font-semibold"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "create_case"}
                    onClick={() => {
                      setAuthMode("create_case");
                      setAuthError(null);
                    }}
                    className={`rounded px-3 py-1.5 transition-colors ${
                      authMode === "create_case"
                        ? "bg-[#0B1F3B] text-[#F4F1EA]"
                        : "text-[#223854] hover:text-[#0B1F3B]"
                    }`}
                  >
                    Create New Case
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "unlock_case"}
                    onClick={() => {
                      setAuthMode("unlock_case");
                      setAuthError(null);
                    }}
                    className={`rounded px-3 py-1.5 transition-colors ${
                      authMode === "unlock_case"
                        ? "bg-[#0B1F3B] text-[#F4F1EA]"
                        : "text-[#223854] hover:text-[#0B1F3B]"
                    }`}
                  >
                    Unlock Existing Case
                  </button>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="mt-3 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#991b1b]"
                  >
                    {authError}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void startSession(authMode);
                  }}
                  className="mt-4 flex flex-col gap-3"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="auth-case-id"
                        className="block text-[11px] font-medium text-[#455972]"
                      >
                        Case ID
                      </label>
                      <input
                        id="auth-case-id"
                        type="text"
                        value={caseInput}
                        onChange={(e) => setCaseInput(e.target.value)}
                        placeholder="FIR-2026-01"
                        className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 font-mono text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-token"
                        className="block text-[11px] font-medium text-[#455972]"
                      >
                        {authMode === "create_case" ? "Set Case Passcode (min 4 chars)" : "Case Passcode / Access Key"}
                      </label>
                      <input
                        id="auth-token"
                        type="password"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        placeholder={authMode === "create_case" ? "Create a passcode" : "Enter passcode"}
                        className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                      />
                    </div>
                  </div>
                  {authMode === "create_case" && (
                    <div>
                      <label
                        htmlFor="auth-case-title"
                        className="block text-[11px] font-medium text-[#455972]"
                      >
                        Case Title / Summary (optional)
                      </label>
                      <input
                        id="auth-case-title"
                        type="text"
                        value={caseTitleInput}
                        onChange={(e) => setCaseTitleInput(e.target.value)}
                        placeholder="e.g., 1930 Digital Arrest & Forged Receipt Complaint"
                        className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                      />
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="pressable mt-1 inline-flex min-h-[44px] w-fit items-center rounded-md bg-[#0B1F3B] px-4 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                  >
                    {authBusy
                      ? "Verifying…"
                      : authMode === "create_case"
                        ? "Create Case & Open Empty Board"
                        : "Unlock Case Vault"}
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#ECE8DF] px-6 py-4">
                <div>
                  <div className="text-xs font-semibold text-[#0B1F3B]">
                    Quick Demo Modes
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#455972]">
                    Walk through a 1-by-1 empty story board or inspect the pre-loaded 8-file case.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void startSession("story_sandbox")}
                    className="pressable min-h-[40px] rounded-md bg-[#0B1F3B] px-3.5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                  >
                    Start Empty Story Board (1-by-1)
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void startSession("sandbox")}
                    className="pressable min-h-[40px] rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3.5 text-xs font-semibold text-[#0B1F3B] hover:bg-[#E5EEF6] disabled:opacity-50"
                  >
                    Open Pre-Loaded Demo
                  </button>
                </div>
              </div>
            </div>
            <PageStageShowDemo mode="WORKBENCH" />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-6" aria-busy="true">
            <div className="h-4 w-48 animate-pulse rounded bg-[#E5EEF6]" />
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[310px_1fr]">
              <div className="space-y-2.5">
                <div className="h-24 animate-pulse rounded-md bg-[#E5EEF6]" />
                <div className="h-24 animate-pulse rounded-md bg-[#E5EEF6]" />
                <div className="h-24 animate-pulse rounded-md bg-[#E5EEF6]" />
              </div>
              <div className="h-72 animate-pulse rounded-md bg-[#E5EEF6]" />
            </div>
          </div>
        ) : data ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.12, ease: EASE_OUT }}
            >
              {activeTab === "BOARD" && (
                <CaseStoryOverview
                  data={data}
                  busy={busy}
                  onOpenEvidence={() => setActiveTab("FILES")}
                  onUploadFiles={handleUploadFiles}
                  onJumpToProblem={(fid) => {
                    setInspectFindingId(fid);
                    setActiveTab("ISSUES");
                  }}
                />
              )}
              {activeTab === "ISSUES" && (
                <div className="flex flex-col gap-3">
                  <CalmWorkbenchTriage
                    data={data}
                    busy={busy}
                    initialSelectedId={inspectFindingId}
                    onReview={async (findingId, decision, reason) => {
                      await handleSubmitReview(findingId, decision, reason ?? "");
                    }}
                    onUploadClick={() => setActiveTab("FILES")}
                    onBackToBoard={() => setActiveTab("FILES")}
                  />
                  <StepFooterBar
                    prevLabel="2. Evidence"
                    onPrev={() => setActiveTab("FILES")}
                    nextLabel="Next: 3. Link Graph"
                    onNext={() => setActiveTab("GRAPH")}
                  />
                </div>
              )}
              {activeTab === "MONEY_TRAIL" && (
                <div className="flex flex-col">
                  <MoneyTrailView events={data.events} findings={data.findings} caseId={data.case_id} />
                  <StepFooterBar
                    prevLabel="2. Evidence"
                    onPrev={() => setActiveTab("FILES")}
                    nextLabel="Next: 4. Report & Export"
                    onNext={() => setActiveTab("AUDIT")}
                  />
                </div>
              )}
              {activeTab === "GRAPH" && (
                <div className="flex flex-col gap-3">
                  {graphFilter && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border-[1.5px] border-[#0B1F3B] bg-[#E5EEF6] px-4 py-2 text-xs text-[#0B1F3B]">
                      <span>
                        <strong className="font-semibold">Pre-filtered from Tree / Entity:</strong>{" "}
                        <span className="font-mono font-bold">{graphFilter}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setGraphFilter(null)}
                        className="rounded border border-[#0B1F3B] bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-semibold hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
                      >
                        Clear filter
                      </button>
                    </div>
                  )}
                  <AiIntelligenceGraphView
                    files={
                      graphFilter
                        ? data.evidence_files.filter(
                            (f) =>
                              f.original_name.toLowerCase().includes(graphFilter.toLowerCase()) ||
                              data.findings.some(
                                (fd) =>
                                  fd.evidence_pointers?.some((p) => p.file_id === f.file_id) &&
                                  fd.summary.toLowerCase().includes(graphFilter.toLowerCase())
                              )
                          )
                        : data.evidence_files
                    }
                    findings={
                      graphFilter
                        ? data.findings.filter(
                            (fd) =>
                              fd.summary.toLowerCase().includes(graphFilter.toLowerCase()) ||
                              fd.evidence_pointers?.some((p) => {
                                const f = data.evidence_files.find((x) => x.file_id === p.file_id);
                                return f?.original_name
                                  .toLowerCase()
                                  .includes(graphFilter.toLowerCase());
                              })
                          )
                        : data.findings
                    }
                    events={data.events}
                    onSelectFinding={(fid) => {
                      setInspectFindingId(fid);
                      setActiveTab("ISSUES");
                    }}
                  />
                  <StepFooterBar
                    prevLabel="2. Evidence"
                    onPrev={() => setActiveTab("FILES")}
                    nextLabel="Next: 4. Report & Export"
                    onNext={() => setActiveTab("AUDIT")}
                  />
                </div>
              )}
              {activeTab === "TIMELINE" && (
                <div className="flex flex-col">
                  <FullTimelineView events={data.events} />
                  <StepFooterBar
                    prevLabel="2. Evidence"
                    onPrev={() => setActiveTab("FILES")}
                    nextLabel="Next: 4. Report & Export"
                    onNext={() => setActiveTab("AUDIT")}
                  />
                </div>
              )}
              {activeTab === "FILES" && (
                <EvidenceReviewWorkspace
                  data={data}
                  busy={busy}
                  onBackToOverview={() => setActiveTab("BOARD")}
                  onUploadFiles={handleUploadFiles}
                  onReview={async (findingId, action, note) => {
                    await handleSubmitReview(findingId, action, note ?? "");
                  }}
                  onInspectProof={(fid) => {
                    setInspectFindingId(fid);
                    setActiveTab("ISSUES");
                  }}
                  onOpenTool={(tool, filter) => {
                    if (tool === "GRAPH") {
                      setGraphFilter(filter ?? null);
                    }
                    setActiveTab(tool);
                  }}
                />
              )}
              {activeTab === "AUDIT" && (
                <div className="flex flex-col">
                  <AuditReportView
                    caseId={data.case_id}
                    auditValid={data.audit_chain_valid}
                    metrics={data.metrics}
                    files={data.evidence_files}
                    findings={data.findings}
                    reviews={data.reviews}
                    reviewerId={reviewerId}
                    busy={busy}
                    onRerunClick={handleRerunClick}
                  />
                  <StepFooterBar
                    prevLabel="3. Link Graph"
                    onPrev={() => setActiveTab("GRAPH")}
                    statusNote="End of workflow — export PDF or JSON dossier above"
                  />
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        ) : null}
      </main>

      {/* Non-blocking Status Banner */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-40"
      >
        <AnimatePresence>
          {statusMessage && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="inline-flex items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3.5 py-2 text-xs font-medium text-[#0B1F3B]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#0B1F3B]" />
              {statusMessage}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
