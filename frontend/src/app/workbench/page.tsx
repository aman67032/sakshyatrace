"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, CheckCircle2, Shield, ShieldAlert, ShieldCheck, UserCheck } from "lucide-react";
import type { CasePayload, ReviewDecision } from "@/lib/types";
import { EASE_OUT } from "@/lib/motion";
import { scanArtifactBatch, sha256Bytes, type BankLedgerEntry } from "@/lib/forensicScanner";
import { IssueWorkspace } from "@/components/IssueWorkspace";
import { FullTimelineView } from "@/components/FullTimelineView";
import { FilesVaultView } from "@/components/FilesVaultView";
import { AuditReportView } from "@/components/AuditReportView";
import { WorkbenchQuickGuide } from "@/components/WorkbenchQuickGuide";

type TopTab = "ISSUES" | "TIMELINE" | "FILES" | "AUDIT";

export default function WorkbenchPage() {
  const prefersReducedMotion = useReducedMotion();
  const [data, setData] = useState<CasePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TopTab>("ISSUES");
  const [reviewerId, setReviewerId] = useState("IO_ANALYST_01");
  const [editingBadge, setEditingBadge] = useState(false);
  const [localPrivacyMode, setLocalPrivacyMode] = useState(false);
  const [localFindingIds, setLocalFindingIds] = useState<Set<string>>(new Set());

  const rerunDialogRef = useRef<HTMLDialogElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const tabBtnRefs = useRef<Record<TopTab, HTMLButtonElement | null>>({
    ISSUES: null,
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

  const syncTabIndicator = useCallback(() => {
    const nav = navRef.current;
    const pill = indicatorRef.current;
    const btn = tabBtnRefs.current[activeTab];
    if (!nav || !pill || !btn) return;
    // Only position pill cleanly when nav buttons sit on one row; still accurate on wrap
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: CasePayload = await res.json();
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load case data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  const executeReanalyze = async () => {
    rerunDialogRef.current?.close();
    setBusy(true);
    setError(null);
    setStatusMessage("Re-running analysis…");
    try {
      const res = await fetch("/api/case/reanalyze", { method: "POST" });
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
          filesToUpload.map(async (f) => ({
            name: f.name,
            bytes: new Uint8Array(await f.arrayBuffer()),
            objectUrl: URL.createObjectURL(f),
          }))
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

  return (
    <div className="min-h-[100dvh] bg-slate-100 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#1F497D] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      {/* Frosted Header (Sticky on desktop, natural flow on small phones) */}
      <header className="surface-glass border-b border-slate-200 lg:sticky lg:top-0 lg:z-30 lg:border-b-0">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="pressable inline-flex items-center gap-2 rounded-md px-1 py-0.5 text-slate-900 hover:bg-slate-100/80"
              title="Back to SakshyaTrace Home"
            >
              <ShieldCheck className="h-5 w-5 text-[#1F497D]" strokeWidth={2} />
              <span className="text-base font-bold tracking-tight">SakshyaTrace</span>
            </Link>
            <Link
              href="/"
              className="pressable inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/75 px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-3 w-3" />
              Overview
            </Link>
            <Link
              href="/verify"
              className="pressable inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Shield className="h-3 w-3 text-emerald-700" />
              Citizen 1930 Check
            </Link>
            {data && (
              <span className="rounded-md border border-slate-200 bg-slate-50/80 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                {data.case_id}
              </span>
            )}
          </div>

          <nav
            ref={navRef}
            aria-label="Primary sections"
            className="relative flex flex-wrap gap-1.5"
          >
            {/* Compositor-only sliding active indicator */}
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 rounded-lg bg-[#1F497D] opacity-0 transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
            />
            {(
              [
                ["ISSUES", `Issues${data ? ` (${data.metrics.findings_count})` : ""}`],
                ["TIMELINE", `Timeline${data ? ` (${data.metrics.events_count})` : ""}`],
                ["FILES", `Evidence files${data ? ` (${data.metrics.files_count})` : ""}`],
                ["AUDIT", `Audit report${data ? ` (${data.reviews.length})` : ""}`],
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
                className={`pressable relative z-10 min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-semibold sm:min-h-[36px] ${
                  activeTab === key
                    ? "text-white"
                    : "text-slate-700 hover:bg-slate-200/50"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <WorkbenchQuickGuide />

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
                  className="w-32 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-base text-slate-900 sm:text-xs"
                />
                <button
                  type="submit"
                  className="pressable min-h-[32px] rounded bg-[#1F497D] px-2.5 text-xs font-semibold text-white"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setEditingBadge(true)}
                title="Change reviewer badge ID"
                className="pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <UserCheck className="h-3.5 w-3.5 text-[#1F497D]" />
                <span className="font-mono">{reviewerId}</span>
              </button>
            )}

            <Link
              href="/verify"
              className="pressable inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Shield className="h-3 w-3 text-emerald-700" />
              Citizen 1930 Check
            </Link>
            {data && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${
                  data.audit_chain_valid
                    ? "bg-emerald-50 text-emerald-900"
                    : "bg-red-50 text-red-900"
                }`}
              >
                {data.audit_chain_valid ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-red-700" />
                )}
                {data.audit_chain_valid ? "Audit valid" : "Audit tampered"}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Materialized Destructive Confirmation Dialog */}
      <dialog
        ref={rerunDialogRef}
        aria-labelledby="rerun-dialog-title"
        className="dialog-material contain-scroll m-auto max-w-md rounded-xl border border-slate-200 bg-white/95 p-5 text-slate-900 shadow-xl backdrop-blur-md"
      >
        <h2 id="rerun-dialog-title" className="text-sm font-bold text-slate-900">
          Re-run analysis on {data?.case_id ?? "this case"}?
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-700">
          Re-running rebuilds the vault and clears{" "}
          <span className="font-mono font-semibold">{data?.reviews.length ?? 0}</span> recorded
          verification {(data?.reviews.length ?? 0) === 1 ? "decision" : "decisions"}. Download the
          JSON dossier first if you want a backup.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => rerunDialogRef.current?.close()}
            className="pressable min-h-[36px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={executeReanalyze}
            className="pressable min-h-[36px] rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
          >
            Re-run analysis
          </button>
        </div>
      </dialog>

      {/* Main Content */}
      <main id="main-content" className="mx-auto max-w-[1360px] p-4 lg:p-6">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
          >
            {error}
          </div>
        )}

        {loading || !data ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading evidence vault and ENF analysis…
          </div>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.12, ease: EASE_OUT }}
            >
              {activeTab === "ISSUES" && (
                <IssueWorkspace
                  findings={data.findings}
                  files={data.evidence_files}
                  enfPlot={data.enf_plot}
                  reviewerId={reviewerId}
                  onSubmitReview={handleSubmitReview}
                />
              )}
              {activeTab === "TIMELINE" && <FullTimelineView events={data.events} />}
              {activeTab === "FILES" && (
                <FilesVaultView
                  files={data.evidence_files}
                  busy={busy}
                  localPrivacyMode={localPrivacyMode}
                  onToggleLocalPrivacyMode={setLocalPrivacyMode}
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
        )}
      </main>

      {/* Non-blocking Apple Frosted Status Toast Pill */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-40"
      >
        <AnimatePresence>
          {statusMessage && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              className="surface-glass inline-flex items-center gap-2 rounded-full border border-slate-300/80 px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-lg"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#1F497D]" />
              {statusMessage}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
