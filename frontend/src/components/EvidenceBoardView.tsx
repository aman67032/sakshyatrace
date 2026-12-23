"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Clock,
  FileAudio,
  FileSpreadsheet,
  FileText,
  Lightbulb,
  Link2,
  Lock,
  MessageSquare,
  Plus,
  Sparkles,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import type { CasePayload, EvidenceFile, Finding, ReviewDecision } from "@/lib/types";
import { humanizeFileType, humanizeFinding } from "@/lib/humanize";
import { reconstructScamPlaybookClient, STORY_CLUE_STEPS } from "@/lib/playbook";

interface EvidenceBoardViewProps {
  data: CasePayload;
  busy: boolean;
  newlyUnlockedIds: Set<string>;
  lastUploadedName: string | null;
  onUploadFiles: (files: File[]) => Promise<void>;
  onReview: (
    findingId: string,
    action: ReviewDecision["action"],
    note?: string
  ) => Promise<void>;
  onInspectFinding: (findingId: string) => void;
}

interface MinedEntity {
  id: string;
  kind: "PERSON" | "UTR_MONEY" | "FORENSIC_TIME";
  label: string;
  sublabel: string;
  eventCount: number;
  fileIds: Set<string>;
  findingIds: Set<string>;
  isHot: boolean;
}

interface BoardEdge {
  key: string;
  d: string;
  stroke: string;
}

function fileIcon(sourceType: EvidenceFile["source_type"]) {
  if (sourceType === "BANK_CSV" || sourceType === "CDR_CSV" || sourceType === "GRID_LOG") {
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#223854]" />;
  }
  if (sourceType === "AUDIO_WAV" || sourceType === "VIDEO_MP4") {
    return <FileAudio className="h-4 w-4 shrink-0 text-[#223854]" />;
  }
  if (sourceType === "WHATSAPP_TXT") {
    return <MessageSquare className="h-4 w-4 shrink-0 text-[#223854]" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-[#0B1F3B]" />;
}

export function EvidenceBoardView({
  data,
  busy,
  newlyUnlockedIds,
  lastUploadedName,
  onUploadFiles,
  onReview,
  onInspectFinding,
}: EvidenceBoardViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const fileElRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const entityElRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const findingElRefs = useRef<Map<string, HTMLElement | null>>(new Map());

  const [dragging, setDragging] = useState(false);
  const [droppingClue, setDroppingClue] = useState<string | null>(null);
  const [clueError, setClueError] = useState<string | null>(null);
  const [focusFileId, setFocusFileId] = useState<string | null>(null);
  const [focusEntityId, setFocusEntityId] = useState<string | null>(null);
  const [focusFindingId, setFocusFindingId] = useState<string | null>(null);
  const [entitySearch, setEntitySearch] = useState("");
  const [entityKindFilter, setEntityKindFilter] = useState<"ALL" | MinedEntity["kind"]>("ALL");
  const [showAllEntities, setShowAllEntities] = useState(false);
  const [findingFilter, setFindingFilter] = useState<"ALL" | "ALERTS" | "INFO">("ALL");
  const [cdrIntelTab, setCdrIntelTab] = useState<"IMEI" | "CONTACTS" | "CIRCLES" | "TOWERS">("IMEI");
  const [briefCopied, setBriefCopied] = useState(false);
  const [savingFindingId, setSavingFindingId] = useState<string | null>(null);
  const [edges, setEdges] = useState<BoardEdge[]>([]);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const files = data.evidence_files ?? [];
  const findings = data.findings ?? [];
  const events = data.events ?? [];

  const playbook = useMemo(
    () => reconstructScamPlaybookClient(events, findings),
    [events, findings]
  );

  // Recommended next evidence prompt based on what is currently missing
  const nextRecommendation = useMemo(() => {
    const types = new Set(files.map((f) => f.source_type));
    if (files.length === 0) {
      return "Board is empty. Drop your first piece of evidence (WhatsApp chat export, payment receipt PDF, or Bank CSV) to start building the case story.";
    }
    if ((types.has("WHATSAPP_TXT") || types.has("PDF_DOC")) && !types.has("BANK_CSV")) {
      return "Claims/UTRs detected without ledger verification — upload a Bank Statement CSV next to trigger automated amount contradiction checks.";
    }
    if (types.has("WHATSAPP_TXT") && types.has("BANK_CSV") && !types.has("CDR_CSV")) {
      return "Chat & Bank ledger linked — upload a Telecom CDR CSV to uncover off-app voice calls inside WhatsApp silence gaps.";
    }
    if (!types.has("AUDIO_WAV") && !types.has("VIDEO_MP4")) {
      return "Upload a call recording (.wav) or video (.mp4) to run 50/100 Hz ENF splice & timestamp forensics.";
    }
    if (types.has("AUDIO_WAV") && !types.has("GRID_LOG")) {
      return "Call audio loaded — upload a 50 Hz Grid Reference Log CSV to recover the blind recording timestamp.";
    }
    return "All core evidence modalities present. Review and Confirm/Reject findings on the right to seal the BSA Sec. 63(4) hash chain.";
  }, [files]);

  // Mine entities (Actors, UTRs, Forensic Time Anchors) from events + findings
  const entities = useMemo<MinedEntity[]>(() => {
    const map = new Map<string, MinedEntity>();
    const add = (
      id: string,
      kind: MinedEntity["kind"],
      label: string,
      sublabel: string,
      fileId?: string,
      findingId?: string,
      isHot = false
    ) => {
      let ent = map.get(id);
      if (!ent) {
        ent = {
          id,
          kind,
          label,
          sublabel,
          eventCount: 0,
          fileIds: new Set<string>(),
          findingIds: new Set<string>(),
          isHot,
        };
        map.set(id, ent);
      }
      if (fileId && !findingId) ent.eventCount += 1;
      if (fileId) ent.fileIds.add(fileId);
      if (findingId) ent.findingIds.add(findingId);
      if (isHot) ent.isHot = true;
    };

    for (const ev of events) {
      if (ev.utr_ref) {
        add(
          `UTR:${ev.utr_ref}`,
          "UTR_MONEY",
          ev.utr_ref,
          typeof ev.amount_inr === "number" ? `₹${ev.amount_inr.toLocaleString("en-IN")}` : "UTR Reference",
          ev.file_id
        );
      }
      if (ev.actor_from && ev.actor_from !== "UNKNOWN") {
        add(`ACTOR:${ev.actor_from}`, "PERSON", ev.actor_from, "Sender / Caller", ev.file_id);
      }
      if (ev.actor_to && ev.actor_to !== "UNKNOWN") {
        add(`ACTOR:${ev.actor_to}`, "PERSON", ev.actor_to, "Payee / Callee", ev.file_id);
      }
    }

    for (const fnd of findings) {
      const fIds = fnd.evidence_pointers.map((p) => p.file_id);
      const utr = typeof fnd.metadata?.utr_ref === "string" ? fnd.metadata.utr_ref : null;
      if (utr) {
        for (const fid of fIds) {
          add(`UTR:${utr}`, "UTR_MONEY", utr, fnd.category.replace(/_/g, " "), fid, fnd.finding_id, fnd.is_alert);
        }
      }
      if (fnd.category === "ENF_SPLICE_DETECTED") {
        const cut = fnd.metadata?.cut_sec;
        const id = `TIME:CUT:${cut ?? fnd.finding_id}`;
        for (const fid of fIds) {
          add(id, "FORENSIC_TIME", `Audio Cut @ ${cut ?? "?"}s`, "50/100 Hz ENF jump", fid, fnd.finding_id, true);
        }
      } else if (fnd.category === "TIMELINE_GAP") {
        const hrs = fnd.metadata?.gap_hours;
        const id = `TIME:GAP:${fnd.finding_id}`;
        for (const fid of fIds) {
          add(id, "FORENSIC_TIME", `${hrs ?? "?"}h Silence Gap`, "Off-app CDR/Bank span", fid, fnd.finding_id, true);
        }
      } else if (fnd.category === "ENF_TIMESTAMP_RECOVERED") {
        const ts = typeof fnd.metadata?.matched_start_iso === "string" ? fnd.metadata.matched_start_iso : "ENF Lock";
        const id = `TIME:ENF:${fnd.finding_id}`;
        for (const fid of fIds) {
          add(id, "FORENSIC_TIME", ts.slice(0, 19).replace("T", " "), "ENF Timestamp Lock", fid, fnd.finding_id, true);
        }
      } else if (fnd.finding_id.startsWith("FND-CDR-IMEI-") && Array.isArray(fnd.metadata?.imeis)) {
        for (const imei of (fnd.metadata.imeis as unknown[]).slice(0, 4)) {
          const imeiStr = String(imei);
          for (const fid of fIds) {
            add(`IMEI:${imeiStr}`, "UTR_MONEY", `IMEI ${imeiStr.slice(-8)}`, imeiStr, fid, fnd.finding_id, true);
          }
        }
      } else if (fnd.finding_id.startsWith("FND-CDR-BURST-") && typeof fnd.metadata?.top_contact === "string") {
        const peer = fnd.metadata.top_contact;
        const cnt = typeof fnd.metadata.top_contact_calls === "number" ? fnd.metadata.top_contact_calls : 0;
        for (const fid of fIds) {
          add(`ACTOR:${peer}`, "PERSON", peer, `Top Contact (${cnt} calls)`, fid, fnd.finding_id, true);
        }
      } else {
        // Link actors mentioned in pointer files to this finding
        for (const ent of map.values()) {
          if (ent.kind === "PERSON" && fIds.some((fid) => ent.fileIds.has(fid))) {
            ent.findingIds.add(fnd.finding_id);
          }
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        Number(b.isHot) - Number(a.isHot) ||
        b.eventCount - a.eventCount ||
        b.findingIds.size - a.findingIds.size
    );
  }, [events, findings]);

  const caseStats = useMemo(() => {
    const alertCount = findings.filter((f) => f.is_alert).length;
    const imeiSet = new Set<string>();
    let sheetsCount = 0;
    for (const f of findings) {
      if (f.finding_id.startsWith("FND-WB-SHEETS-") && typeof f.metadata?.sheet_count === "number") {
        sheetsCount += f.metadata.sheet_count;
      }
      if (Array.isArray(f.metadata?.imeis)) {
        for (const im of f.metadata.imeis) imeiSet.add(String(im));
      }
    }
    const topContacts = entities
      .filter((e) => e.kind === "PERSON" && e.eventCount > 0)
      .sort((a, b) => b.eventCount - a.eventCount)
      .slice(0, 8);
    const maxContactCount = topContacts[0]?.eventCount ?? 1;
    return { alertCount, imeiCount: imeiSet.size, sheetsCount, topContacts, maxContactCount };
  }, [entities, findings]);

  const investigatorBrief = useMemo(() => {
    const sheetsNote =
      caseStats.sheetsCount > 0 ? ` across ${caseStats.sheetsCount} Excel sheet(s)` : "";
    const overviewLine = `Case ${data.case_id}: ${files.length} vaulted file(s)${sheetsNote} containing ${events.length.toLocaleString("en-IN")} indexed record(s), ${entities.length.toLocaleString("en-IN")} linked entity/contact(s), and ${caseStats.alertCount} alert(s) requiring officer review.`;

    const leadContacts = caseStats.topContacts.slice(0, 3);
    const leadsLine =
      leadContacts.length > 0
        ? `Key Number(s) / Party(ies) of Interest (highest activity — verify subscriber KYC before attributing fault): ${leadContacts
            .map((c) => `${c.label} (${c.eventCount.toLocaleString("en-IN")} records)`)
            .join(", ")}.`
        : "No recurring contact/party numbers extracted yet.";

    const imeiLine =
      caseStats.imeiCount > 1
        ? `Device Alert: ${caseStats.imeiCount} unique IMEIs were observed — this indicates possible SIM swapping or multiple handsets and warrants operator KYC / CAF verification.`
        : caseStats.imeiCount === 1
          ? "Device Check: 1 unique IMEI observed across the indexed call records."
          : null;

    const topAlerts = findings
      .filter((f) => f.is_alert)
      .slice(0, 3)
      .map((f) => humanizeFinding(f).title);

    const copyText = [
      `SAKSHYATRACE INVESTIGATOR BRIEF (${data.case_id})`,
      overviewLine,
      leadsLine,
      imeiLine,
      topAlerts.length > 0 ? `Top Alerts: ${topAlerts.join(" | ")}` : "Top Alerts: None flagged yet.",
      `Next Step: ${nextRecommendation}`,
    ]
      .filter(Boolean)
      .join("\n");

    return { overviewLine, leadsLine, imeiLine, topAlerts, copyText };
  }, [data.case_id, files.length, events.length, entities.length, caseStats, findings, nextRecommendation]);

  const cdrIntel = useMemo(() => {
    for (const f of findings) {
      if (f.finding_id.startsWith("FND-WB-SHEETS-") && f.metadata?.cdr_intelligence) {
        return f.metadata.cdr_intelligence as {
          has_duplicate_raw_and_corrected?: boolean;
          target_number?: string;
          imei_timeline: Array<{
            imei: string;
            imsi: string;
            handset: string;
            from: string;
            to: string;
            calls: number;
            duration: string;
            first_tower: string;
          }>;
          top_contacts: Array<{
            number: string;
            name: string;
            circle: string;
            calls: number;
            duration: string;
            is_target?: boolean;
          }>;
          circles: Array<{
            circle: string;
            total: number;
            call_in: number;
            call_out: number;
          }>;
          top_locations: Array<{
            cell_id: string;
            calls: number;
            address: string;
            lat: string;
            lon: string;
          }>;
        };
      }
    }
    return null;
  }, [findings]);

  const filteredEntities = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    return entities.filter((e) => {
      if (entityKindFilter !== "ALL" && e.kind !== entityKindFilter) return false;
      if (q && !e.label.toLowerCase().includes(q) && !e.sublabel.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entities, entitySearch, entityKindFilter]);

  const visibleEntities = useMemo(
    () => (showAllEntities ? filteredEntities : filteredEntities.slice(0, 14)),
    [filteredEntities, showAllEntities]
  );

  const visibleFindings = useMemo(() => {
    if (findingFilter === "ALERTS") return findings.filter((f) => f.is_alert);
    if (findingFilter === "INFO") return findings.filter((f) => !f.is_alert);
    return findings;
  }, [findings, findingFilter]);

  const uploadedNamesLower = useMemo(
    () => new Set(files.map((f) => f.original_name.toLowerCase())),
    [files]
  );

  // Compute highlighted sets when a file, entity, or finding is focused
  const { activeFileIds, activeEntityIds, activeFindingIds } = useMemo(() => {
    if (focusFileId) {
      const fnds = new Set(
        findings
          .filter((f) => f.evidence_pointers.some((p) => p.file_id === focusFileId))
          .map((f) => f.finding_id)
      );
      const ents = new Set(
        entities
          .filter((e) => e.fileIds.has(focusFileId) || [...fnds].some((fid) => e.findingIds.has(fid)))
          .map((e) => e.id)
      );
      return { activeFileIds: new Set([focusFileId]), activeEntityIds: ents, activeFindingIds: fnds };
    }
    if (focusEntityId) {
      const ent = entities.find((e) => e.id === focusEntityId);
      return {
        activeFileIds: new Set(ent ? [...ent.fileIds] : []),
        activeEntityIds: new Set([focusEntityId]),
        activeFindingIds: new Set(ent ? [...ent.findingIds] : []),
      };
    }
    if (focusFindingId) {
      const fnd = findings.find((f) => f.finding_id === focusFindingId);
      const fIds = new Set(fnd?.evidence_pointers.map((p) => p.file_id) ?? []);
      const ents = new Set(
        entities
          .filter((e) => e.findingIds.has(focusFindingId) || [...fIds].some((fid) => e.fileIds.has(fid)))
          .map((e) => e.id)
      );
      return { activeFileIds: fIds, activeEntityIds: ents, activeFindingIds: new Set([focusFindingId]) };
    }
    return { activeFileIds: null, activeEntityIds: null, activeFindingIds: null };
  }, [focusFileId, focusEntityId, focusFindingId, findings, entities]);

  const recomputeEdges = useCallback(() => {
    const root = boardRef.current;
    if (!root || (!focusFileId && !focusEntityId && !focusFindingId)) {
      setEdges([]);
      return;
    }
    const cRect = root.getBoundingClientRect();
    setSvgSize({ w: cRect.width, h: cRect.height });
    const next: BoardEdge[] = [];

    const connect = (
      key: string,
      aEl: HTMLElement | null | undefined,
      bEl: HTMLElement | null | undefined,
      stroke: string
    ) => {
      if (!aEl || !bEl) return;
      const a = aEl.getBoundingClientRect();
      const b = bEl.getBoundingClientRect();
      const x1 = a.right - cRect.left;
      const y1 = a.top + a.height / 2 - cRect.top;
      const x2 = b.left - cRect.left;
      const y2 = b.top + b.height / 2 - cRect.top;
      const span = Math.max(24, (x2 - x1) * 0.45);
      next.push({
        key,
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + span).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - span).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        stroke,
      });
    };

    const fIds = activeFileIds ? [...activeFileIds] : [];
    const eIds = activeEntityIds ? [...activeEntityIds] : [];
    const fndIds = activeFindingIds ? [...activeFindingIds] : [];

    for (const fid of fIds) {
      for (const eid of eIds) {
        const ent = entities.find((e) => e.id === eid);
        if (ent?.fileIds.has(fid)) {
          connect(`fe-${fid}-${eid}`, fileElRefs.current.get(fid), entityElRefs.current.get(eid), "#1a3e6f");
        }
      }
    }
    for (const eid of eIds) {
      const ent = entities.find((e) => e.id === eid);
      if (!ent) continue;
      for (const fndId of fndIds) {
        if (ent.findingIds.has(fndId)) {
          connect(
            `ef-${eid}-${fndId}`,
            entityElRefs.current.get(eid),
            findingElRefs.current.get(fndId),
            ent.isHot ? "#991b1b" : "#0B1F3B"
          );
        }
      }
    }
    setEdges(next);
  }, [focusFileId, focusEntityId, focusFindingId, activeFileIds, activeEntityIds, activeFindingIds, entities]);

  useLayoutEffect(() => {
    recomputeEdges();
  }, [recomputeEdges, files, findings]);

  useEffect(() => {
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => recomputeEdges());
    ro.observe(el);
    window.addEventListener("resize", recomputeEdges);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", recomputeEdges);
    };
  }, [recomputeEdges]);

  const handleDropStoryClue = async (fileName: string) => {
    setDroppingClue(fileName);
    setClueError(null);
    try {
      const res = await fetch(`/case_data/${encodeURIComponent(fileName)}`);
      if (!res.ok) throw new Error(`Could not load sample clue ${fileName}`);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: blob.type || "application/octet-stream" });
      await onUploadFiles([file]);
    } catch (err) {
      setClueError(err instanceof Error ? err.message : "Failed to load sample clue.");
    } finally {
      setDroppingClue(null);
    }
  };

  const newlyUnlockedFindings = useMemo(
    () => findings.filter((f) => newlyUnlockedIds.has(f.finding_id)),
    [findings, newlyUnlockedIds]
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Breakthrough Banner after an incremental upload */}
      {newlyUnlockedFindings.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-[#991b1b]/35 border-l-4 border-l-[#991b1b] bg-[#fef2f2] px-4 py-3 text-xs text-[#0B1F3B]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-bold text-[#991b1b]">
              <Sparkles className="h-4 w-4" />
              Investigation Breakthrough{lastUploadedName ? ` from ${lastUploadedName}` : ""}:{" "}
              {newlyUnlockedFindings.length} new{" "}
              {newlyUnlockedFindings.length === 1 ? "finding" : "findings"} unlocked!
            </span>
          </div>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[#223854]">
            {newlyUnlockedFindings.slice(0, 3).map((f) => (
              <li key={f.finding_id}>
                <strong className="text-[#0B1F3B]">{humanizeFinding(f).title}:</strong> {f.summary}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Progressive Investigation Story Strip */}
      <section className="rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#455972]">
                Case Story Arc · {data.case_id}
              </span>
              <span className="rounded border border-[#BFD3E6] bg-[#E5EEF6] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0B1F3B] tabular-nums">
                {playbook.stages_matched}/{playbook.stages_total} Playbook Stages Observed
              </span>
            </div>
            <p className="mt-1 flex items-start gap-1.5 text-xs text-[#223854]">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0B1F3B]" />
              <span>{nextRecommendation}</span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".csv,.xlsx,.xls,.txt,.pdf,.jpg,.jpeg,.png,.wav,.mp4,.mov,.webm"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void onUploadFiles(Array.from(e.target.files));
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="pressable inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-3.5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy ? "Correlating…" : "Upload Evidence"}
            </button>
          </div>
        </div>

        {/* 6-Stage Horizontal Narrative Arc */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {playbook.stages.map((st) => {
            const observed = st.status === "OBSERVED";
            return (
              <div
                key={st.stage_id}
                className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                  observed
                    ? "border-[#0B1F3B] bg-[#E5EEF6] text-[#0B1F3B]"
                    : "border-dashed border-[#BFD3E6] bg-[#ECE8DF]/60 text-[#455972]"
                }`}
              >
                <div className="flex items-center justify-between gap-1 font-semibold">
                  <span className="truncate">{st.label}</span>
                  {observed && (
                    <span className="rounded bg-[#0B1F3B] px-1.5 py-0.5 font-mono text-[9.5px] text-[#F4F1EA]">
                      {st.hit_count}
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate text-[10.5px]">
                  {observed ? st.evidence_samples[0]?.raw_excerpt : "Awaiting evidence"}
                </div>
              </div>
            );
          })}
        </div>

        {/* 1-by-1 Story Clue Dropper (for live progressive investigation walkthrough) */}
        <div className="mt-4 border-t border-[#BFD3E6] pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#455972]">
            <span>Progressive Story Walkthrough — Drop Sample Clues One by One:</span>
            {clueError && <span className="text-[#991b1b]">{clueError}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STORY_CLUE_STEPS.map((clue) => {
              const alreadyAdded = uploadedNamesLower.has(clue.fileName.toLowerCase());
              const isDropping = droppingClue === clue.fileName;
              return (
                <button
                  key={clue.fileName}
                  type="button"
                  disabled={busy || droppingClue !== null || alreadyAdded}
                  onClick={() => void handleDropStoryClue(clue.fileName)}
                  title={clue.hint}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                    alreadyAdded
                      ? "border-[#BFD3E6] bg-[#E5EEF6] text-[#455972] opacity-75"
                      : "border-[#94a3b8] bg-[#FFFFFF] text-[#0B1F3B] hover:border-[#0B1F3B] hover:bg-[#E5EEF6]"
                  } disabled:cursor-not-allowed`}
                >
                  {alreadyAdded ? (
                    <Check className="h-3 w-3 text-[#0f766e]" />
                  ) : (
                    <Plus className="h-3 w-3 text-[#0B1F3B]" />
                  )}
                  <span>
                    {clue.step}. {clue.title}
                  </span>
                  {isDropping && <span className="font-mono text-[10px]">…</span>}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Empty Board Dropzone OR 3-Column Living Evidence Board */}
      {files.length === 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) void onUploadFiles(Array.from(e.dataTransfer.files));
          }}
          className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-16 text-center transition-colors ${
            dragging
              ? "border-[#0B1F3B] bg-[#BFD3E6]/60"
              : "border-[#BFD3E6] bg-[#F4F1EA]"
          }`}
        >
          <Upload className="mb-3 h-8 w-8 text-[#0B1F3B]" />
          <h2 className="text-base font-bold text-[#0B1F3B]">
            Evidence Board Ready for {data.case_id}
          </h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-[#455972]">
            Drag &amp; drop files here one by one (or click any numbered clue above). Every new upload
            re-correlates the entire case vault to reveal contradictions, call gaps, and ENF splices.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="pressable mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B]"
          >
            <Upload className="h-4 w-4" />
            Add First Evidence File
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {(focusFileId || focusEntityId || focusFindingId) && (
            <div className="flex items-center justify-between rounded-md border border-[#1a3e6f]/30 bg-[#BFD3E6] px-3.5 py-2 text-xs text-[#0B1F3B]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Link2 className="h-3.5 w-3.5" />
                Showing connected evidence links across Files, Entities, and Findings
              </span>
              <button
                type="button"
                onClick={() => {
                  setFocusFileId(null);
                  setFocusEntityId(null);
                  setFocusFindingId(null);
                }}
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                Clear focus <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Police Case Overview & Top Contacts Bar Chart */}
          {files.length > 0 && (
            <div className="mb-4 rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-4">
              {/* Auto-generated Plain-English Investigator Brief */}
              <div className="mb-3 rounded-md border border-[#0B1F3B]/20 bg-[#E5EEF6]/60 p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0B1F3B]">
                    Investigator Case Brief (Auto-Generated from Evidence)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(investigatorBrief.copyText);
                      setBriefCopied(true);
                      setTimeout(() => setBriefCopied(false), 1800);
                    }}
                    className="rounded border border-[#0B1F3B]/30 bg-[#FFFFFF] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B1F3B] hover:border-[#0B1F3B]"
                  >
                    {briefCopied ? "Copied!" : "Copy Brief"}
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-[#0B1F3B]">
                  {investigatorBrief.overviewLine}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                  {investigatorBrief.leadsLine}
                </p>
                {investigatorBrief.imeiLine && (
                  <p className="mt-1 text-xs font-medium leading-relaxed text-[#991b1b]">
                    {investigatorBrief.imeiLine}
                  </p>
                )}
                {investigatorBrief.topAlerts.length > 0 && (
                  <p className="mt-1 text-xs leading-relaxed text-[#223854]">
                    <span className="font-semibold text-[#0B1F3B]">Key anomalies to verify: </span>
                    {investigatorBrief.topAlerts.join(" · ")}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-[#455972]">
                  <span className="font-semibold text-[#0B1F3B]">Recommended next step: </span>
                  {nextRecommendation}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#455972]">Files</div>
                  <div className="text-lg font-bold text-[#0B1F3B]">{files.length}</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#455972]">Rows / Events</div>
                  <div className="text-lg font-bold text-[#0B1F3B]">{events.length.toLocaleString("en-IN")}</div>
                </div>
                <div className="rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#991b1b]">Critical Alerts</div>
                  <div className="text-lg font-bold text-[#991b1b]">{caseStats.alertCount}</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#455972]">All Entities</div>
                  <div className="text-lg font-bold text-[#0B1F3B]">{entities.length}</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#455972]">Unique IMEIs</div>
                  <div className="text-lg font-bold text-[#0B1F3B]">{caseStats.imeiCount}</div>
                </div>
                <div className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-3 py-2">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#455972]">Excel Sheets</div>
                  <div className="text-lg font-bold text-[#0B1F3B]">{caseStats.sheetsCount || "—"}</div>
                </div>
              </div>
              {(() => {
                const dedupContacts =
                  cdrIntel?.top_contacts.filter((c) => !c.is_target).slice(0, 8) ?? [];
                if (dedupContacts.length > 0) {
                  const maxC = dedupContacts[0]?.calls || 1;
                  return (
                    <div className="mt-3 border-t border-[#BFD3E6] pt-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#0B1F3B]">
                          Top Contacted Numbers (deduplicated from MaxCall{cdrIntel?.target_number ? `, excluding target ${cdrIntel.target_number}` : ""})
                        </span>
                        <span className="font-mono text-[10px] text-[#455972]">Click any bar to highlight on board</span>
                      </div>
                      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                        {dedupContacts.map((c) => {
                          const pct = Math.max(4, Math.round((c.calls / maxC) * 100));
                          const entId = `ACTOR:${c.number}`;
                          const active = focusEntityId === entId;
                          return (
                            <button
                              key={c.number}
                              type="button"
                              onClick={() => {
                                setFocusFileId(null);
                                setFocusFindingId(null);
                                setFocusEntityId(active ? null : entId);
                              }}
                              className={`flex items-center gap-2 rounded border px-2 py-1 text-left transition-colors ${
                                active ? "border-[#0B1F3B] bg-[#BFD3E6]" : "border-[#BFD3E6]/70 bg-[#F4F1EA]/60 hover:border-[#0B1F3B]"
                              }`}
                            >
                              <span className="w-24 shrink-0 truncate font-mono text-[11px] font-semibold text-[#0B1F3B]" title={c.name || c.number}>
                                {c.number}
                              </span>
                              <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-[#E5EEF6]">
                                <div className="h-full rounded-sm bg-[#0B1F3B]" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="w-10 shrink-0 text-right font-mono text-[10px] font-semibold text-[#455972]">
                                {c.calls.toLocaleString("en-IN")}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                }
                if (caseStats.topContacts.length === 0) return null;
                return (
                  <div className="mt-3 border-t border-[#BFD3E6] pt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#0B1F3B]">
                        Top Active Numbers / Parties (by exact record count)
                      </span>
                      <span className="font-mono text-[10px] text-[#455972]">Click any bar to highlight on board</span>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                      {caseStats.topContacts.map((c) => {
                        const pct = Math.max(4, Math.round((c.eventCount / caseStats.maxContactCount) * 100));
                        const active = focusEntityId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setFocusFileId(null);
                              setFocusFindingId(null);
                              setFocusEntityId(active ? null : c.id);
                            }}
                            className={`flex items-center gap-2 rounded border px-2 py-1 text-left transition-colors ${
                              active ? "border-[#0B1F3B] bg-[#BFD3E6]" : "border-[#BFD3E6]/70 bg-[#F4F1EA]/60 hover:border-[#0B1F3B]"
                            }`}
                          >
                            <span className="w-24 shrink-0 truncate font-mono text-[11px] font-semibold text-[#0B1F3B]">
                              {c.label}
                            </span>
                            <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-[#E5EEF6]">
                              <div
                                className="h-full rounded-sm bg-[#0B1F3B]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-10 shrink-0 text-right font-mono text-[10px] font-semibold text-[#455972]">
                              {c.eventCount.toLocaleString("en-IN")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Police CDR Deep Intelligence Panel (from multi-sheet Excel workbooks) */}
          {cdrIntel && (
            <div className="mb-4 rounded-lg border border-[#BFD3E6] bg-[#FFFFFF] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#BFD3E6] pb-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1F3B]">
                    Police CDR Deep Intelligence (Multi-Sheet)
                  </h3>
                  {cdrIntel.has_duplicate_raw_and_corrected && (
                    <p className="mt-0.5 text-[10.5px] text-[#991b1b]">
                      Note: Workbook contains both OriginalSheet and Corrected — tables below use deduplicated pre-aggregated sheets.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["IMEI", `Handset & SIM (${cdrIntel.imei_timeline.length})`],
                      ["CONTACTS", `Top Contacts (${cdrIntel.top_contacts.length})`],
                      ["CIRCLES", `Circles (${cdrIntel.circles.length})`],
                      ["TOWERS", `Towers & GPS (${cdrIntel.top_locations.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCdrIntelTab(key)}
                      className={`rounded border px-2.5 py-1 font-mono text-[10px] font-semibold transition-colors ${
                        cdrIntelTab === key
                          ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                          : "border-[#BFD3E6] bg-[#F4F1EA] text-[#455972] hover:border-[#0B1F3B]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {cdrIntelTab === "IMEI" && (
                <div className="flex flex-col gap-2">
                  {cdrIntel.imei_timeline.length > 1 && (
                    <div className="rounded-md border border-[#991b1b]/30 bg-[#fef2f2] px-3 py-1.5 text-[11px] font-medium text-[#991b1b]">
                      Handset / SIM switch alert: {cdrIntel.imei_timeline.length} unique IMEIs observed — verify CAF / KYC for both devices and SIM profiles.
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                  {cdrIntel.imei_timeline.map((it) => (
                    <div key={it.imei} className="rounded-md border border-[#991b1b]/25 bg-[#fef2f2]/40 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#0B1F3B]">IMEI {it.imei}</span>
                        <span className="rounded bg-[#0B1F3B] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F4F1EA]">
                          {it.calls.toLocaleString("en-IN")} calls
                        </span>
                      </div>
                      {it.handset && <div className="mt-1 text-xs font-semibold text-[#223854]">{it.handset}</div>}
                      {it.imsi && <div className="mt-0.5 font-mono text-[10.5px] text-[#455972]">IMSI: {it.imsi}</div>}
                      {(it.from || it.to) && (
                        <div className="mt-0.5 font-mono text-[10.5px] text-[#455972]">
                          Window: {it.from || "?"} → {it.to || "?"} {it.duration ? `· ${it.duration}` : ""}
                        </div>
                      )}
                      {it.first_tower && (
                        <div className="mt-1 text-[10.5px] text-[#455972]">First Tower: {it.first_tower}</div>
                      )}
                    </div>
                  ))}
                  </div>
                </div>
              )}

              {cdrIntelTab === "CONTACTS" && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#BFD3E6] font-mono text-[10px] uppercase text-[#455972]">
                        <th className="py-1.5 pr-3">Number</th>
                        <th className="py-1.5 pr-3">Truecaller / Name</th>
                        <th className="py-1.5 pr-3">Circle / Operator</th>
                        <th className="py-1.5 pr-3 text-right">Calls</th>
                        <th className="py-1.5 text-right">Talk Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cdrIntel.top_contacts.map((c) => (
                        <tr key={c.number} className="border-b border-[#BFD3E6]/40 last:border-0">
                          <td className="py-1.5 pr-3 font-mono font-semibold text-[#0B1F3B]">
                            {c.number}
                            {c.is_target && (
                              <span className="ml-1.5 rounded bg-[#0B1F3B] px-1 py-0.5 font-mono text-[9px] font-bold text-[#F4F1EA]">
                                TARGET
                              </span>
                            )}
                          </td>
                          <td className="max-w-[240px] truncate py-1.5 pr-3 text-[#223854]">{c.name || "—"}</td>
                          <td className="py-1.5 pr-3 text-[#455972]">{c.circle || "—"}</td>
                          <td className="py-1.5 pr-3 text-right font-mono font-semibold text-[#0B1F3B]">
                            {c.calls.toLocaleString("en-IN")}
                          </td>
                          <td className="py-1.5 text-right font-mono text-[#455972]">{c.duration || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {cdrIntelTab === "CIRCLES" && (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {cdrIntel.circles.map((cir) => {
                    const max = cdrIntel.circles[0]?.total || 1;
                    const pct = Math.max(4, Math.round((cir.total / max) * 100));
                    return (
                      <div key={cir.circle} className="flex items-center gap-2 rounded border border-[#BFD3E6]/70 bg-[#F4F1EA]/50 px-2.5 py-1.5">
                        <span className="w-36 shrink-0 truncate text-[11px] font-semibold text-[#0B1F3B]">{cir.circle}</span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-[#E5EEF6]">
                          <div className="h-full rounded-sm bg-[#0B1F3B]" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-12 shrink-0 text-right font-mono text-[10px] font-semibold text-[#455972]">
                          {cir.total.toLocaleString("en-IN")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {cdrIntelTab === "TOWERS" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {cdrIntel.top_locations.map((loc) => {
                    const hasGps = loc.lat && loc.lon && !Number.isNaN(Number(loc.lat)) && !Number.isNaN(Number(loc.lon));
                    return (
                      <div key={loc.cell_id} className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA]/50 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#0B1F3B]">Cell {loc.cell_id}</span>
                          <span className="font-mono text-[10px] font-semibold text-[#0B1F3B]">
                            {loc.calls.toLocaleString("en-IN")} calls
                          </span>
                        </div>
                        <p className="mt-1 text-[10.5px] leading-snug text-[#455972]">
                          {loc.address || "Address not listed in operator export"}
                        </p>
                        {hasGps && (
                          <a
                            href={`https://www.google.com/maps?q=${encodeURIComponent(`${loc.lat},${loc.lon}`)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block font-mono text-[10px] font-semibold text-[#0F766E] hover:underline"
                          >
                            Open GPS ({loc.lat}, {loc.lon}) ↗
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div
            ref={boardRef}
            className="relative grid grid-cols-1 gap-4 lg:grid-cols-[0.95fr_0.85fr_1.2fr] lg:gap-8"
          >
            {edges.length > 0 && svgSize.w > 0 && (
              <svg
                aria-hidden="true"
                width={svgSize.w}
                height={svgSize.h}
                viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
                className="pointer-events-none absolute inset-0 z-10 hidden overflow-visible lg:block"
              >
                {edges.map((e) => (
                  <path
                    key={e.key}
                    d={e.d}
                    fill="none"
                    stroke={e.stroke}
                    strokeWidth={1.75}
                    strokeOpacity={0.35}
                    strokeLinecap="round"
                  />
                ))}
              </svg>
            )}

            {/* Column 1: Vaulted Evidence Files */}
            <section className="relative z-20 flex flex-col gap-2.5 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
              <div className="flex items-center justify-between border-b border-[#BFD3E6] pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#455972]">
                  1. Vaulted Files ({files.length})
                </h3>
                <span className="font-mono text-[10px] text-[#455972]">SHA-256</span>
              </div>
              {files.map((ef) => {
                const isSel = focusFileId === ef.file_id;
                const dimmed = activeFileIds !== null && !activeFileIds.has(ef.file_id);
                const alertCnt = findings.filter(
                  (f) => f.is_alert && f.evidence_pointers.some((p) => p.file_id === ef.file_id)
                ).length;
                return (
                  <button
                    key={ef.file_id}
                    ref={(el) => {
                      fileElRefs.current.set(ef.file_id, el);
                    }}
                    type="button"
                    onClick={() => {
                      setFocusEntityId(null);
                      setFocusFindingId(null);
                      setFocusFileId(isSel ? null : ef.file_id);
                    }}
                    className={`rounded-md border p-3 text-left transition-colors ${
                      isSel
                        ? "border-[#0B1F3B] bg-[#BFD3E6]"
                        : "border-[#BFD3E6] bg-[#FFFFFF] hover:border-[#223854]"
                    } ${dimmed ? "opacity-35" : "opacity-100"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {fileIcon(ef.source_type)}
                        <span className="truncate text-xs font-bold text-[#0B1F3B]">
                          {ef.original_name}
                        </span>
                      </div>
                      {alertCnt > 0 && (
                        <span className="shrink-0 rounded bg-[#fef2f2] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#991b1b]">
                          {alertCnt}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-[#455972]">
                      <Lock className="h-2.5 w-2.5" />
                      <span>{humanizeFileType(ef.source_type)}</span>
                      <span>·</span>
                      <span>{ef.sha256_hash.slice(0, 10)}…</span>
                    </div>
                  </button>
                );
              })}
            </section>

            {/* Column 2: Auto-Mined Entities */}
            <section className="relative z-20 flex flex-col gap-2.5 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
              <div className="flex items-center justify-between border-b border-[#BFD3E6] pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#455972]">
                  2. Extracted Entities ({filteredEntities.length}/{entities.length})
                </h3>
                <span className="font-mono text-[10px] text-[#455972]">Auto-linked</span>
              </div>
              {entities.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <input
                    type="text"
                    value={entitySearch}
                    onChange={(e) => setEntitySearch(e.target.value)}
                    placeholder="Filter number, IMEI, UTR..."
                    className="w-full rounded border border-[#BFD3E6] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] text-[#0B1F3B] placeholder:text-[#455972]/70 focus:border-[#0B1F3B] focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ["ALL", "All"],
                        ["PERSON", "Numbers"],
                        ["UTR_MONEY", "UTR/IMEI"],
                        ["FORENSIC_TIME", "Time/Cut"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setEntityKindFilter(key)}
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                          entityKindFilter === key
                            ? "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                            : "border-[#BFD3E6] bg-[#FFFFFF] text-[#455972] hover:border-[#0B1F3B]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {entities.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#455972]">
                  Entities (UTRs, accounts, speakers, timestamps) appear automatically as evidence is added.
                </p>
              ) : visibleEntities.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#455972]">No entities match that filter.</p>
              ) : (
                <>
                  {visibleEntities.map((ent) => {
                    const isSel = focusEntityId === ent.id;
                    const dimmed = activeEntityIds !== null && !activeEntityIds.has(ent.id);
                    return (
                      <button
                        key={ent.id}
                        ref={(el) => {
                          entityElRefs.current.set(ent.id, el);
                        }}
                        type="button"
                        onClick={() => {
                          setFocusFileId(null);
                          setFocusFindingId(null);
                          setFocusEntityId(isSel ? null : ent.id);
                        }}
                        className={`rounded-md border p-2.5 text-left transition-colors ${
                          isSel
                            ? "border-[#0B1F3B] bg-[#BFD3E6]"
                            : ent.isHot
                              ? "border-[#991b1b]/35 bg-[#fef2f2]/60 hover:border-[#991b1b]"
                              : "border-[#BFD3E6] bg-[#FFFFFF] hover:border-[#223854]"
                        } ${dimmed ? "opacity-35" : "opacity-100"}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 truncate text-xs font-bold text-[#0B1F3B]">
                            {ent.kind === "FORENSIC_TIME" ? (
                              <Clock className="h-3.5 w-3.5 shrink-0 text-[#991b1b]" />
                            ) : ent.kind === "PERSON" ? (
                              <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#223854]" />
                            ) : (
                              <Link2 className="h-3.5 w-3.5 shrink-0 text-[#0B1F3B]" />
                            )}
                            <span className="truncate font-mono">{ent.label}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-[#455972]">
                            {ent.eventCount > 0 ? `${ent.eventCount}r · ` : ""}
                            {ent.fileIds.size}f · {ent.findingIds.size}p
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-[#455972]">{ent.sublabel}</div>
                      </button>
                    );
                  })}
                  {filteredEntities.length > 14 && (
                    <button
                      type="button"
                      onClick={() => setShowAllEntities((v) => !v)}
                      className="rounded border border-[#BFD3E6] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[10.5px] font-semibold text-[#0B1F3B] hover:border-[#0B1F3B]"
                    >
                      {showAllEntities
                        ? "Show top 14 only"
                        : `Show all ${filteredEntities.length} entities`}
                    </button>
                  )}
                </>
              )}
            </section>

            {/* Column 3: Active Findings & Contradictions */}
            <section className="relative z-20 flex flex-col gap-2.5 rounded-lg border border-[#BFD3E6] bg-[#F4F1EA] p-4">
              <div className="flex items-center justify-between border-b border-[#BFD3E6] pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#455972]">
                  3. Findings &amp; Contradictions ({visibleFindings.length}/{findings.length})
                </h3>
                <span className="font-mono text-[10px] text-[#455972]">Sign-off</span>
              </div>
              {findings.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["ALL", `All (${findings.length})`],
                      ["ALERTS", `Alerts (${caseStats.alertCount})`],
                      ["INFO", `Summaries (${findings.length - caseStats.alertCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFindingFilter(key)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                        findingFilter === key
                          ? key === "ALERTS"
                            ? "border-[#991b1b] bg-[#991b1b] text-[#F4F1EA]"
                            : "border-[#0B1F3B] bg-[#0B1F3B] text-[#F4F1EA]"
                          : "border-[#BFD3E6] bg-[#FFFFFF] text-[#455972] hover:border-[#0B1F3B]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {visibleFindings.map((fnd) => {
                const h = humanizeFinding(fnd);
                const isSel = focusFindingId === fnd.finding_id;
                const isNew = newlyUnlockedIds.has(fnd.finding_id);
                const dimmed = activeFindingIds !== null && !activeFindingIds.has(fnd.finding_id);
                const dec = fnd.review_decision?.action;
                return (
                  <div
                    key={fnd.finding_id}
                    ref={(el) => {
                      findingElRefs.current.set(fnd.finding_id, el);
                    }}
                    onClick={() => {
                      setFocusFileId(null);
                      setFocusEntityId(null);
                      setFocusFindingId(isSel ? null : fnd.finding_id);
                    }}
                    className={`cursor-pointer rounded-md border p-3 transition-colors ${
                      isSel
                        ? "border-[#0B1F3B] bg-[#BFD3E6]"
                        : fnd.is_alert
                          ? "border-[#991b1b]/35 bg-[#FFFFFF] hover:border-[#991b1b]"
                          : "border-[#BFD3E6] bg-[#FFFFFF] hover:border-[#223854]"
                    } ${dimmed ? "opacity-35" : "opacity-100"}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#0B1F3B]">{h.title}</span>
                      <div className="flex items-center gap-1">
                        {isNew && (
                          <span className="rounded bg-[#991b1b] px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#F4F1EA]">
                            NEW
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            fnd.is_alert
                              ? "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]"
                              : "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]"
                          }`}
                        >
                          {fnd.confidence}
                        </span>
                      </div>
                    </div>

                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#223854]">{fnd.summary}</p>

                    {fnd.evidence_pointers[0] && (
                      <div className="mt-2 rounded border border-[#BFD3E6] bg-[#ECE8DF]/70 px-2.5 py-1.5 font-mono text-[10px] text-[#223854]">
                        <span className="font-semibold text-[#0B1F3B]">
                          {fnd.evidence_pointers[0].original_name} ({fnd.evidence_pointers[0].locator}):
                        </span>{" "}
                        {fnd.evidence_pointers[0].raw_excerpt.slice(0, 120)}
                      </div>
                    )}

                    <div
                      className="mt-2.5 flex flex-wrap items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {dec ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                            dec === "CONFIRMED"
                              ? "border-[#0F766E]/40 bg-[#ecfdf5] text-[#0F766E]"
                              : dec === "REJECTED_FALSE_ALARM" || dec === "DISMISSED_BENIGN"
                                ? "border-[#991b1b]/35 bg-[#fef2f2] text-[#991b1b]"
                                : "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]"
                          }`}
                        >
                          {dec === "CONFIRMED"
                            ? "✓ Confirmed"
                            : dec === "REJECTED_FALSE_ALARM"
                              ? "✕ Rejected"
                              : dec.replace(/_/g, " ")}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || savingFindingId === fnd.finding_id}
                            onClick={async () => {
                              setSavingFindingId(fnd.finding_id);
                              try {
                                await onReview(fnd.finding_id, "CONFIRMED");
                              } finally {
                                setSavingFindingId(null);
                              }
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded bg-[#0B1F3B] px-2.5 text-[11px] font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            {savingFindingId === fnd.finding_id ? "Saving…" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            disabled={busy || savingFindingId === fnd.finding_id}
                            onClick={async () => {
                              setSavingFindingId(fnd.finding_id);
                              try {
                                await onReview(fnd.finding_id, "REJECTED_FALSE_ALARM");
                              } finally {
                                setSavingFindingId(null);
                              }
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded border border-[#991b1b]/40 bg-[#fef2f2] px-2.5 text-[11px] font-semibold text-[#991b1b] hover:bg-[#991b1b] hover:text-[#F4F1EA] disabled:opacity-50"
                          >
                            <X className="h-3 w-3" />
                            {savingFindingId === fnd.finding_id ? "Saving…" : "Reject"}
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => onInspectFinding(fnd.finding_id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B1F3B] hover:underline"
                      >
                        Inspect proof
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
