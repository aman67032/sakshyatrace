"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  Grid3x3,
  Link2,
  X,
} from "lucide-react";
import type { EvidenceFile, Finding, TimelineEvent } from "@/lib/types";
import { humanizeFileType, humanizeFinding } from "@/lib/humanize";
import {
  buildFileDateMap,
  DATA_CATEGORY_META,
  formatEvidenceDate,
  getDataCategory,
  getFindingTimestampMs,
  type DataCategoryId,
} from "@/lib/evidenceSort";

interface AiIntelligenceGraphViewProps {
  files: EvidenceFile[];
  findings: Finding[];
  events?: TimelineEvent[];
  onSelectFinding?: (findingId: string) => void;
}

type ViewMode = "FOCUS" | "MATRIX";
type SortMode = "PRIORITY" | "DATE_ASC" | "DATE_DESC" | "CATEGORY";
type MatrixColId = "LEDGER" | "TAMPER_AI" | "ENF" | "TIMELINE" | "FIREWALL" | "CONTROL";

interface OverlayEdge {
  key: string;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  dashed: boolean;
}

const MATRIX_COLS: Array<{ id: MatrixColId; label: string }> = [
  { id: "LEDGER", label: "Ledger / UTR" },
  { id: "TAMPER_AI", label: "Tamper / AI" },
  { id: "ENF", label: "Audio ENF" },
  { id: "TIMELINE", label: "Timeline" },
  { id: "FIREWALL", label: "Firewall" },
  { id: "CONTROL", label: "Control / Info" },
];

function getMatrixCol(f: Finding): MatrixColId {
  if (!f.is_alert) return "CONTROL";
  if (f.category === "EVIDENCE_FIREWALL_ALERT") return "FIREWALL";
  if (f.category.startsWith("ENF_")) return "ENF";
  if (f.category === "TIMELINE_GAP" || f.category === "AMBIGUOUS_TZ") return "TIMELINE";
  if (
    f.category === "METADATA_TAMPER" ||
    f.category === "PIXEL_FORENSIC_ANOMALY" ||
    f.category === "AI_PROVENANCE_INDICATOR" ||
    f.category === "AI_SEMANTIC_LEAD" ||
    f.category === "INVOICE_MATH_MISMATCH"
  ) {
    return "TAMPER_AI";
  }
  return "LEDGER";
}

function edgeColorForFinding(f: Finding): string {
  if (!f.is_alert) return "#081825";
  if (f.category.startsWith("ENF_")) return "#2d120d";
  if (
    f.category === "CONTRADICTION" ||
    f.category === "UNVERIFIED_UTR" ||
    f.category === "TIMELINE_GAP" ||
    f.category === "MONEY_TRAIL_HOLD"
  ) {
    return "#940400";
  }
  return "#2d120d";
}

const PRIORITY_RANK = { critical: 0, attention: 1, info: 2 };

export function AiIntelligenceGraphView({
  files,
  findings,
  events = [],
  onSelectFinding,
}: AiIntelligenceGraphViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("FOCUS");
  const [categoryFilter, setCategoryFilter] = useState<DataCategoryId | "ALL">("ALL");
  const [sortMode, setSortMode] = useState<SortMode>("PRIORITY");
  const [tz, setTz] = useState<"IST" | "UTC">("IST");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [edges, setEdges] = useState<OverlayEdge[]>([]);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const fileRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const findingRefs = useRef<Map<string, HTMLElement | null>>(new Map());

  const fileDates = useMemo(() => buildFileDateMap(events), [events]);

  const findingsByFile = useMemo(() => {
    const map = new Map<string, Finding[]>();
    for (const ef of files) map.set(ef.file_id, []);
    for (const fnd of findings) {
      const seen = new Set<string>();
      for (const ptr of fnd.evidence_pointers) {
        if (seen.has(ptr.file_id)) continue;
        seen.add(ptr.file_id);
        const list = map.get(ptr.file_id) ?? [];
        list.push(fnd);
        map.set(ptr.file_id, list);
      }
    }
    return map;
  }, [files, findings]);

  const categoryCounts = useMemo(() => {
    const map = new Map<DataCategoryId, number>();
    for (const ef of files) {
      const cat = getDataCategory(ef.source_type);
      map.set(cat, (map.get(cat) ?? 0) + 1);
    }
    return map;
  }, [files]);

  const visibleFiles = useMemo(() => {
    const base =
      categoryFilter === "ALL"
        ? files.slice()
        : files.filter((f) => getDataCategory(f.source_type) === categoryFilter);

    return base.sort((a, b) => {
      if (sortMode === "DATE_ASC" || sortMode === "DATE_DESC") {
        const da = fileDates.get(a.file_id)?.earliestMs;
        const db = fileDates.get(b.file_id)?.earliestMs;
        if (da === null || da === undefined) return 1;
        if (db === null || db === undefined) return -1;
        return sortMode === "DATE_ASC" ? da - db : db - da;
      }
      if (sortMode === "CATEGORY") {
        const ca = DATA_CATEGORY_META[getDataCategory(a.source_type)].order;
        const cb = DATA_CATEGORY_META[getDataCategory(b.source_type)].order;
        if (ca !== cb) return ca - cb;
      }
      return a.original_name.localeCompare(b.original_name);
    });
  }, [files, categoryFilter, sortMode, fileDates]);

  const visibleFindings = useMemo(() => {
    const allowedFileIds = new Set(visibleFiles.map((f) => f.file_id));
    const base =
      categoryFilter === "ALL"
        ? findings.slice()
        : findings.filter((fnd) =>
            fnd.evidence_pointers.some((p) => allowedFileIds.has(p.file_id))
          );

    return base.sort((a, b) => {
      if (sortMode === "DATE_ASC" || sortMode === "DATE_DESC") {
        const ta = getFindingTimestampMs(a, fileDates);
        const tb = getFindingTimestampMs(b, fileDates);
        if (ta === null) return 1;
        if (tb === null) return -1;
        return sortMode === "DATE_ASC" ? ta - tb : tb - ta;
      }
      if (sortMode === "CATEGORY") {
        return a.category.localeCompare(b.category);
      }
      return (
        PRIORITY_RANK[humanizeFinding(a).priority] -
        PRIORITY_RANK[humanizeFinding(b).priority]
      );
    });
  }, [findings, visibleFiles, categoryFilter, sortMode, fileDates]);

  // When a file is selected, also identify co-linked sibling files that share findings with it
  const { activeFileIds, activeFindingIds, relatedFileIds } = useMemo(() => {
    if (selectedFileId) {
      const linkedFnds = findingsByFile.get(selectedFileId) ?? [];
      const fndIds = new Set(linkedFnds.map((f) => f.finding_id));
      const coFiles = new Set<string>();
      for (const fnd of linkedFnds) {
        for (const ptr of fnd.evidence_pointers) {
          if (ptr.file_id !== selectedFileId) coFiles.add(ptr.file_id);
        }
      }
      const allActiveFiles = new Set<string>([selectedFileId, ...coFiles]);
      return { activeFileIds: allActiveFiles, activeFindingIds: fndIds, relatedFileIds: coFiles };
    }
    if (selectedFindingId) {
      const fnd = findings.find((f) => f.finding_id === selectedFindingId);
      const fileIds = new Set(fnd?.evidence_pointers.map((p) => p.file_id) ?? []);
      return {
        activeFileIds: fileIds,
        activeFindingIds: new Set([selectedFindingId]),
        relatedFileIds: new Set<string>(),
      };
    }
    return {
      activeFileIds: null,
      activeFindingIds: null,
      relatedFileIds: new Set<string>(),
    };
  }, [selectedFileId, selectedFindingId, findingsByFile, findings]);

  const groupedFiles = useMemo(() => {
    const groups = new Map<DataCategoryId, EvidenceFile[]>();
    for (const ef of visibleFiles) {
      const cat = getDataCategory(ef.source_type);
      const list = groups.get(cat) ?? [];
      list.push(ef);
      groups.set(cat, list);
    }
    return Array.from(groups.entries()).sort(
      (a, b) => DATA_CATEGORY_META[a[0]].order - DATA_CATEGORY_META[b[0]].order
    );
  }, [visibleFiles]);

  const recomputeEdges = useCallback(() => {
    const container = containerRef.current;
    if (!container || viewMode !== "FOCUS" || (!selectedFileId && !selectedFindingId)) {
      setEdges([]);
      return;
    }

    const cRect = container.getBoundingClientRect();
    setSvgSize({ w: cRect.width, h: cRect.height });
    const nextEdges: OverlayEdge[] = [];

    const makeCurve = (
      key: string,
      fromEl: HTMLElement | null | undefined,
      toEl: HTMLElement | null | undefined,
      stroke: string,
      dashed: boolean
    ) => {
      if (!fromEl || !toEl) return;
      const a = fromEl.getBoundingClientRect();
      const b = toEl.getBoundingClientRect();
      const x1 = a.right - cRect.left;
      const y1 = a.top + a.height / 2 - cRect.top;
      const x2 = b.left - cRect.left;
      const y2 = b.top + b.height / 2 - cRect.top;
      const span = Math.max(40, (x2 - x1) * 0.52);
      nextEdges.push({
        key,
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + span).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - span).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        x1,
        y1,
        x2,
        y2,
        stroke,
        dashed,
      });
    };

    if (selectedFileId) {
      const linkedFnds = (findingsByFile.get(selectedFileId) ?? []).filter((f) =>
        visibleFindings.some((vf) => vf.finding_id === f.finding_id)
      );
      for (const fnd of linkedFnds) {
        const stroke = edgeColorForFinding(fnd);
        // Primary solid line: selected file -> linked finding
        makeCurve(
          `src-${selectedFileId}-${fnd.finding_id}`,
          fileRefs.current.get(selectedFileId),
          findingRefs.current.get(fnd.finding_id),
          stroke,
          false
        );
        // Secondary dashed lines: co-linked evidence files -> same finding
        const seenCo = new Set<string>();
        for (const ptr of fnd.evidence_pointers) {
          if (ptr.file_id === selectedFileId || seenCo.has(ptr.file_id)) continue;
          seenCo.add(ptr.file_id);
          makeCurve(
            `co-${ptr.file_id}-${fnd.finding_id}`,
            fileRefs.current.get(ptr.file_id),
            findingRefs.current.get(fnd.finding_id),
            stroke,
            true
          );
        }
      }
    } else if (selectedFindingId) {
      const fnd = visibleFindings.find((f) => f.finding_id === selectedFindingId);
      if (fnd) {
        const stroke = edgeColorForFinding(fnd);
        const seen = new Set<string>();
        for (const ptr of fnd.evidence_pointers) {
          if (seen.has(ptr.file_id)) continue;
          seen.add(ptr.file_id);
          makeCurve(
            `fnd-${ptr.file_id}-${fnd.finding_id}`,
            fileRefs.current.get(ptr.file_id),
            findingRefs.current.get(fnd.finding_id),
            stroke,
            false
          );
        }
      }
    }

    setEdges(nextEdges);
  }, [viewMode, selectedFileId, selectedFindingId, findingsByFile, visibleFindings]);

  useLayoutEffect(() => {
    recomputeEdges();
  }, [recomputeEdges, visibleFiles, categoryFilter, sortMode, tz]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => recomputeEdges());
    ro.observe(el);
    window.addEventListener("resize", recomputeEdges);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", recomputeEdges);
    };
  }, [recomputeEdges]);

  const hasSelection = selectedFileId !== null || selectedFindingId !== null;

  return (
    <div className="flex flex-col gap-4">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#bfcfde] bg-[#fffdf7] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("ALL")}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              categoryFilter === "ALL"
                ? "border-[#2d120d] bg-[#f2e8e5] text-[#2d120d]"
                : "border-[#bfcfde] bg-[#fffdf7] text-[#2c3e4e] hover:bg-[#eef3f7]"
            }`}
          >
            All ({files.length})
          </button>
          {(Object.keys(DATA_CATEGORY_META) as DataCategoryId[]).map((cat) => {
            const count = categoryCounts.get(cat) ?? 0;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(categoryFilter === cat ? "ALL" : cat)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? "border-[#2d120d] bg-[#f2e8e5] text-[#2d120d]"
                    : "border-[#bfcfde] bg-[#fffdf7] text-[#2c3e4e] hover:bg-[#eef3f7]"
                }`}
              >
                {DATA_CATEGORY_META[cat].label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Sort evidence and findings"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="h-8 rounded-md border border-[#8fa9c2] bg-[#fffdf7] px-2.5 text-xs text-[#081825]"
          >
            <option value="PRIORITY">Sort: Priority</option>
            <option value="DATE_ASC">Sort: Event Date (Oldest)</option>
            <option value="DATE_DESC">Sort: Event Date (Newest)</option>
            <option value="CATEGORY">Sort: Data Type</option>
          </select>

          <button
            type="button"
            onClick={() => setTz((prev) => (prev === "IST" ? "UTC" : "IST"))}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#8fa9c2] bg-[#fffdf7] px-2.5 font-mono text-[11px] font-medium text-[#2c3e4e] hover:bg-[#eef3f7]"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            {tz}
          </button>

          <div className="inline-flex overflow-hidden rounded-md border border-[#8fa9c2]">
            <button
              type="button"
              onClick={() => setViewMode("FOCUS")}
              className={`inline-flex h-8 items-center gap-1 px-2.5 text-xs font-medium ${
                viewMode === "FOCUS"
                  ? "bg-[#2d120d] text-[#fffdf7]"
                  : "bg-[#fffdf7] text-[#2c3e4e] hover:bg-[#eef3f7]"
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              Focus
            </button>
            <button
              type="button"
              onClick={() => setViewMode("MATRIX")}
              className={`inline-flex h-8 items-center gap-1 border-l border-[#8fa9c2] px-2.5 text-xs font-medium ${
                viewMode === "MATRIX"
                  ? "bg-[#2d120d] text-[#fffdf7]"
                  : "bg-[#fffdf7] text-[#2c3e4e] hover:bg-[#eef3f7]"
              }`}
            >
              <Grid3x3 className="h-3.5 w-3.5" />
              Matrix
            </button>
          </div>
        </div>
      </div>

      {hasSelection && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#2d120d]/30 bg-[#f2e8e5] px-3.5 py-2 text-xs text-[#081825]">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Linked trace for{" "}
              <strong className="font-semibold">
                {selectedFileId
                  ? files.find((f) => f.file_id === selectedFileId)?.original_name
                  : humanizeFinding(
                      findings.find((f) => f.finding_id === selectedFindingId) ?? findings[0]
                    ).title}
              </strong>
            </span>
            {relatedFileIds.size > 0 && (
              <span className="font-mono text-[10.5px] text-[#2c3e4e]">
                Solid = selected · Dashed = co-linked evidence ({relatedFileIds.size})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedFileId(null);
              setSelectedFindingId(null);
            }}
            className="inline-flex items-center gap-1 font-medium text-[#2d120d] hover:underline"
          >
            Clear
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mode 1: Clean Sorted Focus Layout + Dynamic SVG Link Lines ONLY When Selected */}
      {viewMode === "FOCUS" && (
        <div
          ref={containerRef}
          className="relative grid grid-cols-1 gap-4 lg:grid-cols-[minmax(290px,0.9fr)_1.15fr] lg:gap-20"
        >
          {/* Dynamic SVG Connector Overlay (Desktop Only, Active Only on Selection) */}
          {edges.length > 0 && svgSize.w > 0 && (
            <svg
              aria-hidden="true"
              width={svgSize.w}
              height={svgSize.h}
              viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
              className="pointer-events-none absolute inset-0 z-10 hidden overflow-visible lg:block"
            >
              {edges.map((e) => (
                <g key={e.key}>
                  <path
                    d={e.d}
                    fill="none"
                    stroke={e.stroke}
                    strokeWidth={e.dashed ? 1.5 : 2.25}
                    strokeOpacity={e.dashed ? 0.55 : 0.9}
                    strokeDasharray={e.dashed ? "5 4" : undefined}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={e.x1}
                    cy={e.y1}
                    r={e.dashed ? 3 : 4}
                    fill={e.stroke}
                    fillOpacity={e.dashed ? 0.7 : 1}
                  />
                  <circle
                    cx={e.x2}
                    cy={e.y2}
                    r={e.dashed ? 3 : 4}
                    fill={e.stroke}
                    fillOpacity={e.dashed ? 0.7 : 1}
                  />
                </g>
              ))}
            </svg>
          )}

          {/* Left: Evidence Files Grouped by Data Type */}
          <div className="relative z-20 flex flex-col gap-3 rounded-lg border border-[#bfcfde] bg-[#fffdf7] p-4">
            <div className="flex items-center justify-between border-b border-[#bfcfde] pb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#536575]">
                Evidence Sources ({visibleFiles.length})
              </h3>
              <span className="font-mono text-[10.5px] text-[#536575]">Click to link</span>
            </div>

            <div className="flex flex-col gap-3">
              {groupedFiles.map(([cat, catFiles]) => (
                <div key={cat} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold text-[#2c3e4e]">
                      {DATA_CATEGORY_META[cat].label}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#536575] tabular-nums">
                      {catFiles.length}
                    </span>
                  </div>
                  {catFiles.map((ef) => {
                    const linked = findingsByFile.get(ef.file_id) ?? [];
                    const alertCount = linked.filter((f) => f.is_alert).length;
                    const dateInfo = fileDates.get(ef.file_id);
                    const isSelected = selectedFileId === ef.file_id;
                    const isRelated = relatedFileIds.has(ef.file_id);
                    const isDimmed = activeFileIds !== null && !activeFileIds.has(ef.file_id);
                    return (
                      <button
                        key={ef.file_id}
                        ref={(el) => {
                          fileRefs.current.set(ef.file_id, el);
                        }}
                        type="button"
                        onClick={() => {
                          setSelectedFindingId(null);
                          setSelectedFileId(isSelected ? null : ef.file_id);
                        }}
                        className={`w-full rounded-md border px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? "border-[#2d120d] bg-[#f2e8e5]"
                            : isRelated
                              ? "border-dashed border-[#2d120d]/50 bg-[#f2e8e5]/50"
                              : "border-[#bfcfde] bg-[#eef3f7]/50 hover:border-[#8fa9c2] hover:bg-[#eef3f7]"
                        } ${isDimmed ? "opacity-30" : "opacity-100"}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="break-words text-xs font-semibold text-[#081825]">
                            {ef.original_name}
                          </span>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                              alertCount > 0
                                ? "border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
                                : "border-[#bfcfde] bg-[#fffdf7] text-[#536575]"
                            }`}
                          >
                            {linked.length}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-[#536575]">
                          <span>{humanizeFileType(ef.source_type)}</span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {formatEvidenceDate(dateInfo?.earliestIso, tz)}
                          </span>
                          {dateInfo?.tzConfidence === "AMBIGUOUS" && (
                            <span className="rounded border border-[#2d120d]/25 bg-[#f2e8e5] px-1 text-[9.5px] font-semibold text-[#2d120d]">
                              TZ?
                            </span>
                          )}
                          {isRelated && (
                            <span className="rounded border border-[#bfcfde] bg-[#eef3f7] px-1 text-[9.5px] font-semibold text-[#081825]">
                              Co-linked
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Right: Full Untruncated Finding Cards */}
          <div className="relative z-20 flex flex-col gap-3 rounded-lg border border-[#bfcfde] bg-[#fffdf7] p-4">
            <div className="flex items-center justify-between border-b border-[#bfcfde] pb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#536575]">
                Findings &amp; Forensic Leads ({visibleFindings.length})
              </h3>
              <span className="font-mono text-[10.5px] text-[#536575]">Click to trace</span>
            </div>

            <div className="flex flex-col gap-2">
              {visibleFindings.map((fnd) => {
                const h = humanizeFinding(fnd);
                const isSelected = selectedFindingId === fnd.finding_id;
                const isLinked = activeFindingIds !== null && activeFindingIds.has(fnd.finding_id);
                const isDimmed = activeFindingIds !== null && !isLinked;
                const tsMs = getFindingTimestampMs(fnd, fileDates);
                const sourceCount = new Set(fnd.evidence_pointers.map((p) => p.file_id)).size;

                return (
                  <div
                    key={fnd.finding_id}
                    ref={(el) => {
                      findingRefs.current.set(fnd.finding_id, el);
                    }}
                    onClick={() => {
                      setSelectedFileId(null);
                      setSelectedFindingId(isSelected ? null : fnd.finding_id);
                    }}
                    className={`cursor-pointer rounded-md border p-3 transition-colors ${
                      isSelected
                        ? "border-[#2d120d] bg-[#f2e8e5]"
                        : isLinked && selectedFileId
                          ? fnd.is_alert
                            ? "border-[#940400]/50 bg-[#f9e6e5]/60"
                            : "border-[#081825]/40 bg-[#eef3f7]"
                          : fnd.is_alert
                            ? "border-[#940400]/25 bg-[#fffdf7] hover:border-[#940400]/50"
                            : "border-[#bfcfde] bg-[#fffdf7] hover:border-[#8fa9c2]"
                    } ${isDimmed ? "opacity-30" : "opacity-100"}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-semibold leading-snug text-[#081825] sm:text-[13px]">
                        {h.title}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          fnd.is_alert
                            ? "border-[#940400]/30 bg-[#f9e6e5] text-[#940400]"
                            : "border-[#bfcfde] bg-[#eef3f7] text-[#081825]"
                        }`}
                      >
                        {fnd.confidence}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#536575]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{h.badgeLabel}</span>
                        <span>·</span>
                        <span>
                          {sourceCount} {sourceCount === 1 ? "source" : "sources"}
                        </span>
                        {tsMs !== null && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              {formatEvidenceDate(new Date(tsMs).toISOString(), tz)}
                            </span>
                          </>
                        )}
                      </div>

                      {onSelectFinding && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFinding(fnd.finding_id);
                          }}
                          className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-[#2d120d] hover:underline"
                        >
                          Inspect
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: Files x Finding Categories Matrix Grid */}
      {viewMode === "MATRIX" && (
        <div className="overflow-x-auto rounded-lg border border-[#bfcfde] bg-[#fffdf7]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#bfcfde] bg-[#eef3f7] text-[11px] font-semibold text-[#2c3e4e]">
                <th className="px-4 py-2.5">Evidence File</th>
                <th className="px-3 py-2.5">Data Type</th>
                <th className="px-3 py-2.5">Event Date ({tz})</th>
                {MATRIX_COLS.map((col) => (
                  <th key={col.id} className="whitespace-nowrap px-2.5 py-2.5 text-center">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#bfcfde]">
              {visibleFiles.map((ef) => {
                const cat = getDataCategory(ef.source_type);
                const dateInfo = fileDates.get(ef.file_id);
                const linked = findingsByFile.get(ef.file_id) ?? [];
                return (
                  <tr key={ef.file_id} className="hover:bg-[#eef3f7]/60">
                    <td className="max-w-[240px] px-4 py-2.5 font-medium text-[#081825]">
                      <div className="truncate" title={ef.original_name}>
                        {ef.original_name}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span className="inline-flex rounded border border-[#bfcfde] bg-[#eef3f7] px-2 py-0.5 text-[10.5px] font-medium text-[#081825]">
                        {DATA_CATEGORY_META[cat].label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[#536575] tabular-nums">
                      {formatEvidenceDate(dateInfo?.earliestIso, tz)}
                    </td>
                    {MATRIX_COLS.map((col) => {
                      const matches = linked.filter((f) => getMatrixCol(f) === col.id);
                      const count = matches.length;
                      return (
                        <td key={col.id} className="px-2.5 py-2.5 text-center">
                          {count === 0 ? (
                            <span className="text-[#8fa9c2]">—</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (onSelectFinding) onSelectFinding(matches[0].finding_id);
                              }}
                              className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1.5 font-mono text-[11px] font-semibold tabular-nums ${
                                col.id === "CONTROL"
                                  ? "border border-[#bfcfde] bg-[#eef3f7] text-[#081825] hover:bg-[#bfcfde]/40"
                                  : "border border-[#940400]/30 bg-[#f9e6e5] text-[#940400] hover:bg-[#f2e8e5]"
                              }`}
                              title={matches.map((m) => humanizeFinding(m).title).join(" | ")}
                            >
                              {count}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
