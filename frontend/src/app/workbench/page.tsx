"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2, ChevronDown, ShieldAlert, ShieldCheck, UserCheck } from "lucide-react";
import type { CasePayload, ReviewDecision } from "@/lib/types";
import { EASE_OUT } from "@/lib/motion";
import { scanArtifactBatch, sha256Bytes, type BankLedgerEntry } from "@/lib/forensicScanner";
import { CalmWorkbenchTriage } from "@/components/CalmWorkbenchTriage";
import { MoneyTrailView } from "@/components/MoneyTrailView";
import { FullTimelineView } from "@/components/FullTimelineView";
import { FilesVaultTwoCol } from "@/components/FilesVaultTwoCol";
import { AuditReportView } from "@/components/AuditReportView";
import { AiIntelligenceGraphView } from "@/components/AiIntelligenceGraphView";
import { WorkbenchQuickGuide } from "@/components/WorkbenchQuickGuide";
import { PageStageShowDemo } from "@/components/PageStageShowDemo";

type TopTab = "ISSUES" | "MONEY_TRAIL" | "GRAPH" | "TIMELINE" | "FILES" | "AUDIT";

export default function WorkbenchPage() {
  const prefersReducedMotion = useReducedMotion();
  const [data, setData] = useState<CasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TopTab>("FILES");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [reviewerId, setReviewerId] = useState("IO_ANALYST_01");
  const [editingBadge, setEditingBadge] = useState(false);
  const [localPrivacyMode, setLocalPrivacyMode] = useState(false);
  const [localFindingIds, setLocalFindingIds] = useState<Set<string>>(new Set());
  const localObjectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      for (const u of localObjectUrlsRef.current) URL.revokeObjectURL(u);
      localObjectUrlsRef.current = [];
    };
  }, []);
  const [authRequired, setAuthRequired] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [caseInput, setCaseInput] = useState("CASE-SYN-001");
  const [tokenInput, setTokenInput] = useState("");

  const rerunDialogRef = useRef<HTMLDialogElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabBtnRefs = useRef<Record<TopTab, HTMLButtonElement | null>>({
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

  const syncTabIndicator = useCallback(() => {
    const nav = navRef.current;
    const pill = indicatorRef.current;
    const isStepTab = activeTab === "FILES" || activeTab === "ISSUES" || activeTab === "AUDIT";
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

  const startSession = async (mode: "investigator" | "sandbox") => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "investigator"
            ? { mode: "investigator", caseId: caseInput, token: tokenInput }
            : { mode: "sandbox" }
        ),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `HTTP ${res.status}`);
      }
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
    try {
      if (localPrivacyMode && data) {
        const existingBank = new Map<string, BankLedgerEntry>();
        const fileMap = new Map(data.evidence_files.map((f) => [f.file_id, f]));
        for (const ev of data.events) {
          if (ev.source_type === "BANK_CSV" && ev.utr_ref && typeof ev.amount_inr === "number") {
            const bf = fileMap.get(ev.file_id);
            if (!bf) continue;
            existingBank.set(ev.utr_ref.toUpperCase(), {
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
        const batch = await scanArtifactBatch(rawInputs, existingBank);
        const newIds = new Set(localFindingIds);
        batch.findings.forEach((f) => newIds.add(f.finding_id));
        setLocalFindingIds(newIds);

        const nextFiles = [...data.evidence_files, ...batch.files];
        const nextEvents = [...data.events, ...batch.events];
        const nextFindings = [...batch.findings, ...data.findings];
        const alertsCount = nextFindings.filter((f) => f.is_alert).length;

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
        if (batch.findings.length > 0) setActiveTab("ISSUES");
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
      if (latestJson) setData(latestJson);
      setStatusMessage("File(s) added and analyzed.");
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

    const res = await fetch(`/api/findings/${encodeURIComponent(findingId)}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reviewer_id: reviewerId.trim() || "IO_ANALYST_01",
        action,
        note,
      }),
    });
    if (!res.ok) throw new Error(`Could not save review (HTTP ${res.status})`);
    await loadCase();
    setStatusMessage("Decision saved to SHA-256 chain.");
  };

  const isToolTabActive =
    activeTab === "MONEY_TRAIL" || activeTab === "GRAPH" || activeTab === "TIMELINE";

  return (
    <div className="min-h-[100dvh] bg-[#ECE8DF] text-[#0B1F3B]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#0B1F3B] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#F4F1EA]"
      >
        Skip to content
      </a>

      {/* Single Clean Workbench Top Bar */}
      <header className="border-b border-[#BFD3E6] bg-[#F4F1EA] lg:sticky lg:top-0 lg:z-30">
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
                  ["FILES", `1. Files${data ? ` (${data.metrics.files_count})` : ""}`],
                  ["ISSUES", `2. Problems${data ? ` (${data.metrics.findings_count})` : ""}`],
                  ["AUDIT", `3. Report${data ? ` (${data.reviews.length})` : ""}`],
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

            <div ref={toolsMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-expanded={toolsOpen}
                className={`pressable inline-flex min-h-[38px] items-center gap-1 rounded-md border px-3 py-1 text-xs font-semibold sm:min-h-[34px] ${
                  toolsOpen || isToolTabActive
                    ? "border-[#0B1F3B] bg-[#BFD3E6] text-[#0B1F3B]"
                    : "border-[#BFD3E6] bg-[#F4F1EA] text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                }`}
              >
                <span>Tools</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    toolsOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {toolsOpen && (
                <div className="absolute right-0 z-30 mt-1.5 flex w-44 flex-col gap-0.5 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] p-1">
                  {(
                    [
                      ["MONEY_TRAIL", "Money Trail"],
                      ["GRAPH", "Link Graph"],
                      ["TIMELINE", `Timeline${data ? ` (${data.metrics.events_count})` : ""}`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      ref={(el) => {
                        tabBtnRefs.current[key] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setActiveTab(key);
                        setToolsOpen(false);
                      }}
                      className={`w-full rounded-[4px] px-3 py-2 text-left text-xs font-medium transition-colors ${
                        activeTab === key
                          ? "bg-[#0B1F3B] text-[#F4F1EA]"
                          : "text-[#223854] hover:bg-[#E5EEF6] hover:text-[#0B1F3B]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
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
                  Workbench Session Required
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                  Sign in with a Case ID and access key, or open the isolated demo sandbox.
                </p>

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
                    void startSession("investigator");
                  }}
                  className="mt-5 flex flex-col gap-3"
                >
                  <div className="text-xs font-semibold text-[#0B1F3B]">
                    Investigator Case Vault
                  </div>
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
                        placeholder="CASE-2026-01"
                        className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 font-mono text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-token"
                        className="block text-[11px] font-medium text-[#455972]"
                      >
                        Access Key
                      </label>
                      <input
                        id="auth-token"
                        type="password"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        placeholder="Enter access key"
                        className="mt-1 w-full rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2 text-xs text-[#0B1F3B] focus:border-[#0B1F3B] focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="pressable mt-1 inline-flex min-h-[44px] w-fit items-center rounded-md bg-[#0B1F3B] px-4 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                  >
                    {authBusy ? "Verifying…" : "Unlock Case Vault"}
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#ECE8DF] px-6 py-4">
                <div>
                  <div className="text-xs font-semibold text-[#0B1F3B]">
                    Demo Sandbox (CASE-SYN-001)
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#455972]">
                    Isolated workspace for testing uploads and reviews.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => startSession("sandbox")}
                  className="pressable min-h-[44px] rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-4 text-xs font-semibold text-[#0B1F3B] hover:bg-[#E5EEF6] disabled:opacity-50"
                >
                  Launch Sandbox
                </button>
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
              {activeTab === "ISSUES" && (
                <div className="flex flex-col gap-3">
                  <CalmWorkbenchTriage
                    data={data}
                    busy={busy}
                    onReview={async (findingId, decision, reason) => {
                      await handleSubmitReview(findingId, decision, reason ?? "");
                    }}
                    onUploadClick={() => setActiveTab("FILES")}
                  />
                </div>
              )}
              {activeTab === "MONEY_TRAIL" && (
                <MoneyTrailView events={data.events} caseId={data.case_id} />
              )}
              {activeTab === "GRAPH" && (
                <AiIntelligenceGraphView
                  files={data.evidence_files}
                  findings={data.findings}
                  events={data.events}
                  onSelectFinding={() => setActiveTab("ISSUES")}
                />
              )}
              {activeTab === "TIMELINE" && <FullTimelineView events={data.events} />}
              {activeTab === "FILES" && (
                <FilesVaultTwoCol
                  files={data.evidence_files}
                  findings={data.findings}
                  busy={busy}
                  onUploadFiles={handleUploadFiles}
                />
              )}
              {activeTab === "AUDIT" && (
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
