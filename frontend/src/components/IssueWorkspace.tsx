"use client";

import React, { useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Info,
  Scale,
  XCircle,
} from "lucide-react";
import type { EnfPlotData, EvidenceFile, Finding, ReviewDecision } from "@/lib/types";
import { formatReviewAction, humanizeFinding } from "@/lib/humanize";
import { getModelCardForFinding, getOtherSideForFinding } from "@/lib/claimLedger";
import { APPLE_SPRING, EASE_OUT, project, rubberband } from "@/lib/motion";
import { EvidenceVisualProof } from "@/components/EvidenceVisualProof";

interface IssueWorkspaceProps {
  findings: Finding[];
  files: EvidenceFile[];
  enfPlot: EnfPlotData | null;
  reviewerId: string;
  onSubmitReview: (
    findingId: string,
    action: ReviewDecision["action"],
    note: string
  ) => Promise<void>;
}

type FilterMode = "ALL" | "PENDING" | "ALERTS" | "INFO";

const PRIORITY_DOT: Record<"critical" | "attention" | "info", string> = {
  critical: "bg-[#991b1b]",
  attention: "bg-[#1a3e6f]",
  info: "bg-[#0f172a]",
};

const PRIORITY_BADGE: Record<"critical" | "attention" | "info", string> = {
  critical: "bg-[#fef2f2] text-[#991b1b] border-[#991b1b]/30",
  attention: "bg-[#e8eff7] text-[#1a3e6f] border-[#1a3e6f]/25",
  info: "bg-[#f1f5f9] text-[#0f172a] border-[#cbd5e1]",
};

const PRIORITY_RANK: Record<"critical" | "attention" | "info", number> = {
  critical: 0,
  attention: 1,
  info: 2,
};

const detailVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    x: dir === 0 ? 0 : dir > 0 ? 12 : -12,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir === 0 ? 0 : dir > 0 ? -12 : 12,
  }),
};

export function IssueWorkspace({
  findings,
  files,
  enfPlot,
  reviewerId,
  onSubmitReview,
}: IssueWorkspaceProps) {
  const prefersReducedMotion = useReducedMotion();
  const [filter, setFilter] = useState<FilterMode>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(
    findings[0]?.finding_id ?? null
  );
  const [direction, setDirection] = useState<number>(1);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Mobile (<1024px) 1:1 interruptible drag-to-close refs (zero per-frame setState)
  const detailSheetRef = useRef<HTMLDivElement>(null);
  const activeAnimRef = useRef<{ stop: () => void } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    axisLocked: "x" | "y" | null;
    startX: number;
    startY: number;
    lastX: number;
    samples: Array<{ x: number; t: number }>;
  }>({
    active: false,
    axisLocked: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    samples: [],
  });

  const sortedFindings = useMemo(() => {
    return findings.slice().sort((a, b) => {
      const pa = PRIORITY_RANK[humanizeFinding(a).priority];
      const pb = PRIORITY_RANK[humanizeFinding(b).priority];
      return pa - pb;
    });
  }, [findings]);

  const visibleFindings = useMemo(() => {
    return sortedFindings.filter((f) => {
      if (filter === "PENDING") return !f.review_decision;
      if (filter === "ALERTS") return f.is_alert;
      if (filter === "INFO") return !f.is_alert;
      return true;
    });
  }, [sortedFindings, filter]);

  const activeFinding =
    sortedFindings.find((f) => f.finding_id === selectedId) ??
    visibleFindings[0] ??
    sortedFindings[0] ??
    null;

  const reviewedCount = findings.filter((f) => Boolean(f.review_decision)).length;
  const progressRatio = reviewedCount / Math.max(1, findings.length);
  const nextUnreviewed = sortedFindings.find(
    (f) => !f.review_decision && f.finding_id !== activeFinding?.finding_id
  );

  const selectFindingWithDirection = (targetId: string) => {
    const prevIdx = sortedFindings.findIndex((f) => f.finding_id === activeFinding?.finding_id);
    const nextIdx = sortedFindings.findIndex((f) => f.finding_id === targetId);
    setDirection(nextIdx >= prevIdx ? 1 : -1);
    setSelectedId(targetId);
    setNote("");
    if (detailSheetRef.current) {
      detailSheetRef.current.style.transform = "";
    }
    setMobileDetailOpen(true);
  };

  const goToNextUnreviewed = () => {
    const candidate = nextUnreviewed ?? sortedFindings.find((f) => !f.review_decision);
    if (candidate) {
      selectFindingWithDirection(candidate.finding_id);
    }
  };

  const handleDecision = async (action: ReviewDecision["action"]) => {
    if (!activeFinding) return;
    setSubmitting(true);
    try {
      await onSubmitReview(activeFinding.finding_id, action, note);
      setNote("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyNav = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowDown" && idx < visibleFindings.length - 1) {
      e.preventDefault();
      setDirection(1);
      setSelectedId(visibleFindings[idx + 1].finding_id);
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      setDirection(-1);
      setSelectedId(visibleFindings[idx - 1].finding_id);
    }
  };

  const onSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!mobileDetailOpen || window.innerWidth >= 1024) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "AUDIO" || tag === "INPUT" || tag === "BUTTON" || tag === "SVG" || tag === "PATH") {
      return;
    }
    activeAnimRef.current?.stop();
    dragRef.current = {
      active: true,
      axisLocked: null,
      startX: e.clientX,
      startY: e.clientY,
      lastX: 0,
      samples: [{ x: e.clientX, t: performance.now() }],
    };
  };

  const onSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = detailSheetRef.current;
    if (!st.active || !el) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (!st.axisLocked) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.1) {
        st.axisLocked = "y";
        st.active = false;
        return;
      }
      st.axisLocked = "x";
      el.setPointerCapture(e.pointerId);
    }

    const offsetX = dx < 0 ? rubberband(dx, el.clientWidth || 320, 0.35) : dx;
    st.lastX = offsetX;
    st.samples.push({ x: e.clientX, t: performance.now() });
    if (st.samples.length > 5) st.samples.shift();
    el.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
  };

  const onSheetPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = detailSheetRef.current;
    if (!st.active || st.axisLocked !== "x" || !el) {
      dragRef.current.active = false;
      return;
    }
    dragRef.current.active = false;
    if (el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }

    const first = st.samples[0];
    const last = st.samples[st.samples.length - 1];
    const dt = Math.max(16, last.t - first.t) / 1000;
    const vx = (last.x - first.x) / dt;
    const projectedX = st.lastX + project(vx, 0.99);
    const width = el.clientWidth || 320;

    if (projectedX > width * 0.38 || st.lastX > width * 0.45) {
      activeAnimRef.current = animate(
        st.lastX,
        width + 24,
        {
          ...APPLE_SPRING,
          duration: 0.24,
          onUpdate: (v) => {
            el.style.transform = `translate3d(${v.toFixed(1)}px, 0, 0)`;
          },
          onComplete: () => {
            el.style.transform = "";
            setMobileDetailOpen(false);
          },
        }
      );
    } else {
      activeAnimRef.current = animate(st.lastX, 0, {
        ...APPLE_SPRING,
        onUpdate: (v) => {
          el.style.transform = `translate3d(${v.toFixed(1)}px, 0, 0)`;
        },
        onComplete: () => {
          el.style.transform = "";
        },
      });
    }
  };

  const activeHuman = activeFinding ? humanizeFinding(activeFinding) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Top Progress & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#cbd5e1] bg-[#ffffff] px-4 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-xs font-medium text-[#0f172a] tabular-nums">
              {reviewedCount} of {findings.length} reviewed
            </div>
            <div className="mt-1.5 h-1.5 w-40 overflow-hidden rounded-full bg-[#f1f5f9]">
              <div
                className="h-full w-full origin-left rounded-full bg-[#1a3e6f] transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
                style={{ transform: `scaleX(${progressRatio.toFixed(4)})` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter issues">
            {(
              [
                ["ALL", `All (${findings.length})`],
                ["PENDING", `Needs review (${findings.length - reviewedCount})`],
                ["ALERTS", `Alerts (${findings.filter((f) => f.is_alert).length})`],
                ["INFO", `Benign / Info (${findings.filter((f) => !f.is_alert).length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={`pressable min-h-[40px] rounded-md px-2.5 text-xs font-medium sm:min-h-[34px] ${
                  filter === key
                    ? "bg-[#1a3e6f] text-[#ffffff]"
                    : "border border-[#cbd5e1] bg-[#e9edf2] text-[#334155] hover:bg-[#f1f5f9]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={!nextUnreviewed && reviewedCount === findings.length}
          onClick={goToNextUnreviewed}
          className="pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#94a3b8] bg-[#ffffff] px-3 text-xs font-medium text-[#1a3e6f] hover:bg-[#f1f5f9] disabled:opacity-45 sm:min-h-[34px]"
        >
          {reviewedCount === findings.length ? "All issues reviewed" : "Next unreviewed"}
          {reviewedCount < findings.length && <ArrowRight className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Master-Detail 2-Pane Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
        {/* Left Issue Queue with popLayout choreography on filter change */}
        <div
          className={`relative flex flex-col gap-2 ${
            mobileDetailOpen ? "hidden lg:flex" : "flex"
          }`}
        >
          {visibleFindings.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#94a3b8] bg-[#ffffff] p-6 text-center text-xs text-[#334155]">
              No issues match this filter.
            </div>
          ) : (
            <AnimatePresence mode="popLayout" initial={false}>
              {visibleFindings.map((f, idx) => {
                const h = humanizeFinding(f);
                const isSelected = activeFinding?.finding_id === f.finding_id;
                return (
                  <motion.button
                    key={f.finding_id}
                    layout={prefersReducedMotion ? false : "position"}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: EASE_OUT }}
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => selectFindingWithDirection(f.finding_id)}
                    onKeyDown={(e) => handleKeyNav(e, idx)}
                    className={`pressable w-full rounded-md border p-3.5 text-left ${
                      isSelected
                        ? "border-[#1a3e6f] border-l-[3px] bg-[#e8eff7]"
                        : "border-[#cbd5e1] bg-[#ffffff] hover:border-[#94a3b8] hover:bg-[#f1f5f9]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                          PRIORITY_BADGE[h.priority]
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOT[h.priority]}`} />
                        {h.badgeLabel}
                      </span>

                      {f.review_decision ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f172a]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0f172a]" strokeWidth={2} />
                          {formatReviewAction(f.review_decision.action)}
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[#475569]">Needs review</span>
                      )}
                    </div>

                    <div className="mt-2 text-sm font-semibold leading-snug text-[#0f172a]">
                      {h.title}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">{h.subtitle}</p>
                  </motion.button>
                );
              })}
            </AnimatePresence>
          )}
        </div>

        {/* Right Investigation Canvas */}
        <div
          ref={detailSheetRef}
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerEnd}
          onPointerCancel={onSheetPointerEnd}
          className={`relative min-w-0 overflow-hidden rounded-lg border border-[#cbd5e1] bg-[#ffffff] p-4 sm:p-5 ${
            mobileDetailOpen ? "flex flex-col gap-4" : "hidden lg:flex lg:flex-col lg:gap-4"
          }`}
        >
          {activeFinding && activeHuman ? (
            <AnimatePresence mode="popLayout" custom={prefersReducedMotion ? 0 : direction} initial={false}>
              <motion.div
                key={activeFinding.finding_id}
                custom={prefersReducedMotion ? 0 : direction}
                variants={detailVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: EASE_OUT }}
                className="flex min-w-0 flex-col gap-4"
              >
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="pressable inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-md border border-[#cbd5e1] px-3 text-xs font-semibold text-[#0f172a] lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to all issues
                </button>

                {/* Issue Headline */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#cbd5e1] pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-xs font-semibold ${
                          PRIORITY_BADGE[activeHuman.priority]
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOT[activeHuman.priority]}`}
                        />
                        {activeHuman.badgeLabel}
                      </span>
                      <span className="text-xs text-[#475569]">
                        {activeFinding.confidence.toLowerCase()} confidence
                      </span>
                      {activeFinding.review_decision && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f1f5f9] px-2.5 py-0.5 text-xs font-semibold text-[#0f172a]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0f172a]" />
                          {formatReviewAction(activeFinding.review_decision.action)} by{" "}
                          {activeFinding.review_decision.reviewer_id}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-bold tracking-tight text-[#0f172a]">
                      {activeHuman.title}
                    </h2>
                    <p className="mt-1 text-sm text-[#334155]">{activeHuman.nextStepHint}</p>
                  </div>
                </div>

                {activeFinding.uncertainty_reason && (
                  <div className="flex items-start gap-2.5 rounded-md border border-[#1a3e6f]/25 bg-[#e8eff7] p-3 text-xs leading-relaxed text-[#1a3e6f]">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1a3e6f]" strokeWidth={1.75} />
                    <span>{activeFinding.uncertainty_reason}</span>
                  </div>
                )}

                {/* Visual Proof Centerpiece */}
                <EvidenceVisualProof
                  finding={activeFinding}
                  enfPlot={enfPlot}
                  files={files}
                />

                {/* Expandable Technical Forensic Proof */}
                <details className="group rounded-md border border-[#cbd5e1] bg-[#f1f5f9]">
                  <summary className="flex min-h-[44px] items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-[#0f172a] select-none">
                    <span>
                      Technical forensic proof ({activeFinding.evidence_pointers.length} linked{" "}
                      {activeFinding.evidence_pointers.length === 1 ? "source" : "sources"} &amp;
                      SHA-256 hashes)
                    </span>
                    <ChevronDown className="h-4 w-4 text-[#475569] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-open:rotate-180" />
                  </summary>
                  <div className="flex flex-col gap-2.5 border-t border-[#cbd5e1] bg-[#ffffff] p-3.5">
                    <p className="text-xs text-[#334155]">{activeFinding.summary}</p>
                    {activeFinding.evidence_pointers.map((ptr, idx) => (
                      <div
                        key={idx}
                        className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#0f172a]">{ptr.original_name}</span>
                          <span className="max-w-full break-all rounded bg-[#ffffff] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1a3e6f]">
                            {ptr.locator}
                          </span>
                        </div>
                        <pre className="mt-1.5 overflow-x-auto rounded border border-[#cbd5e1] bg-[#e9edf2] p-2 font-mono text-[11px] whitespace-pre-wrap text-[#0f172a]">
                          {ptr.raw_excerpt}
                        </pre>
                        <div className="mt-1.5 break-all font-mono text-[10.5px] text-[#475569] tabular-nums">
                          SHA-256: {ptr.sha256}
                        </div>
                      </div>
                    ))}
                  </div>
                </details>

                {/* Expandable 'The Other Side' & Court Model Validation Card */}
                {(() => {
                  const otherSide = getOtherSideForFinding(activeFinding);
                  const modelCard = getModelCardForFinding(activeFinding);
                  return (
                    <details className="group rounded-md border border-[#cbd5e1] bg-[#f1f5f9]">
                      <summary className="flex min-h-[44px] items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-[#0f172a] select-none">
                        <span className="inline-flex items-center gap-1.5">
                          <Scale className="h-3.5 w-3.5 text-[#1a3e6f]" />
                          The Other Side &amp; Court Model Card (competing hypotheses, BNSS s. 94 next step, method limits)
                        </span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#475569] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-open:rotate-180" />
                      </summary>
                      <div className="space-y-3 border-t border-[#cbd5e1] bg-[#ffffff] p-3.5 text-xs text-[#334155]">
                        <div>
                          <div className="font-semibold text-[#0f172a]">
                            Alternative non-malicious explanations
                          </div>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[#334155]">
                            {otherSide.alternative_explanations.map((alt, i) => (
                              <li key={i}>{alt}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-2.5">
                            <div className="font-semibold text-[#0f172a]">
                              What would cut against this alert
                            </div>
                            <p className="mt-1 text-[#334155]">{otherSide.evidence_against_alert}</p>
                          </div>
                          <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-2.5">
                            <div className="font-semibold text-[#0f172a]">
                              Recommended lawful next step
                            </div>
                            <p className="mt-1 text-[#334155]">{otherSide.lawful_next_step}</p>
                          </div>
                        </div>
                        <div className="rounded-md border border-[#cbd5e1] bg-[#f1f5f9] p-3">
                          <div className="font-semibold text-[#0f172a]">
                            Court Validation Record (Model Card)
                          </div>
                          <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                            <div>
                              <dt className="text-[11px] text-[#475569]">Method</dt>
                              <dd className="font-medium text-[#0f172a]">{modelCard.method}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#475569]">Version</dt>
                              <dd className="font-mono text-[11px] text-[#1a3e6f]">
                                {modelCard.model_version}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#475569]">Training / calibration</dt>
                              <dd className="text-[#334155]">{modelCard.training_data}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#475569]">Measured error / caveat</dt>
                              <dd className="text-[#334155]">{modelCard.measured_error_note}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#475569]">Compression limits</dt>
                              <dd className="text-[#334155]">{modelCard.compression_robustness}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#475569]">Reproduce command</dt>
                              <dd className="break-all font-mono text-[11px] text-[#0f172a]">
                                {modelCard.reproduce_cmd}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      </div>
                    </details>
                  );
                })()}

                {/* Friendly Decision Bar */}
                <div className="rounded-lg border border-[#cbd5e1] bg-[#f1f5f9] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="issue-note-input"
                      className="text-xs font-semibold text-[#0f172a]"
                    >
                      Record your verification decision (as{" "}
                      <span className="font-mono text-[#1a3e6f]">{reviewerId}</span>)
                    </label>
                    {nextUnreviewed && (
                      <button
                        type="button"
                        onClick={goToNextUnreviewed}
                        className="pressable text-xs font-semibold text-[#1a3e6f] hover:underline"
                      >
                        Skip to next unreviewed →
                      </button>
                    )}
                  </div>

                  <input
                    id="issue-note-input"
                    type="text"
                    autoComplete="off"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional note (e.g. verified against bank statement row 6)"
                    className="mt-2 w-full rounded-md border border-[#94a3b8] bg-[#ffffff] px-3 py-2 text-base text-[#0f172a] placeholder:text-[#475569] sm:text-xs"
                  />

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision("CONFIRMED")}
                      className="pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[#0f172a] px-3.5 py-2 text-xs font-semibold text-[#ffffff] hover:bg-[#1a3e6f] disabled:opacity-50 sm:min-h-[38px]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {submitting ? "Saving…" : "Confirm issue"}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision("REJECTED_FALSE_ALARM")}
                      className="pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#991b1b]/40 bg-[#fef2f2] px-3 py-2 text-xs font-semibold text-[#991b1b] hover:bg-[#e8eff7] disabled:opacity-50 sm:min-h-[38px]"
                    >
                      <XCircle className="h-4 w-4 text-[#991b1b]" />
                      False alarm
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision("DISMISSED_BENIGN")}
                      className="pressable min-h-[44px] rounded-md border border-[#94a3b8] bg-[#ffffff] px-3 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#e9edf2] disabled:opacity-50 sm:min-h-[38px]"
                    >
                      Dismiss benign
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision("MARKED_INCONCLUSIVE")}
                      className="pressable min-h-[44px] rounded-md border border-[#1a3e6f]/30 bg-[#e8eff7] px-3 py-2 text-xs font-semibold text-[#1a3e6f] hover:bg-[#e8d9d4] disabled:opacity-50 sm:min-h-[38px]"
                    >
                      Mark inconclusive
                    </button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="p-8 text-center text-sm text-[#334155]">
              Select an issue on the left to inspect its evidence.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
