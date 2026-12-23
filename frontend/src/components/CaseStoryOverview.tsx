"use client";

import React, { useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Copy, Plus, Upload } from "lucide-react";
import type { CasePayload } from "@/lib/types";
import { humanizeFinding } from "@/lib/humanize";

interface CaseStoryOverviewProps {
  data: CasePayload;
  busy?: boolean;
  onOpenEvidence: () => void;
  onUploadFiles?: (files: File[]) => Promise<void>;
  onJumpToProblem?: (findingId: string) => void;
}

const PROGRESSIVE_CLUES = [
  { file: "whatsapp_chat_export.txt", label: "1. Complainant WhatsApp Export" },
  { file: "fake_payment_receipt.pdf", label: "2. Suspect Payment Receipt PDF" },
  { file: "bank_statement_nodal.csv", label: "3. Bank Nodal Statement CSV" },
  { file: "cdr_telecom_log.csv", label: "4. Telecom CDR Call Log CSV" },
  { file: "call_recording_stripped.wav", label: "5. Stripped Call Recording WAV" },
  { file: "grid_reference_50hz.csv", label: "6. 50 Hz Grid Reference Log CSV" },
] as const;

const STORY_STAGES = [
  { step: 1, title: "First Contact", desc: "Initial message or call" },
  { step: 2, title: "Trust / Lure", desc: "Identity or pretext built" },
  { step: 3, title: "Demand / Pressure", desc: "Urgency or OTP/amount ask" },
  { step: 4, title: "Payment / Transfer", desc: "UPI / bank ledger movement" },
  { step: 5, title: "Cover-up / Edit", desc: "Metadata or receipt tamper" },
  { step: 6, title: "Deletion / Gap", desc: "Missing record or splice" },
] as const;

export function CaseStoryOverview({
  data,
  busy = false,
  onOpenEvidence,
  onUploadFiles,
  onJumpToProblem,
}: CaseStoryOverviewProps) {
  const uploadRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [droppingClue, setDroppingClue] = useState<string | null>(null);
  const [clueError, setClueError] = useState<string | null>(null);
  const [cdrIntelTab, setCdrIntelTab] = useState<"IMEI" | "CONTACTS" | "CIRCLES" | "TOWERS">("IMEI");

  const files = data.evidence_files ?? [];
  const events = data.events ?? [];
  const findings = data.findings ?? [];

  const alertCount = useMemo(
    () => findings.filter((f) => f.is_alert).length,
    [findings]
  );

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

  // Extract unique entities / top active parties (deduplicated via MaxCall when available)
  const { entityCount, topParties } = useMemo(() => {
    const counts = new Map<string, number>();
    const fileNames = new Set(files.map((f) => f.original_name));
    const bump = (raw?: string | null) => {
      const val = raw?.trim();
      if (!val || val.length < 2 || fileNames.has(val)) return;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    };

    events.forEach((ev) => {
      bump(ev.actor_from);
      bump(ev.actor_to);
      bump(ev.utr_ref);
    });

    if (cdrIntel && cdrIntel.top_contacts.length > 0) {
      const dedup = cdrIntel.top_contacts
        .filter((c) => !c.is_target)
        .slice(0, 6)
        .map((c): [string, number] => [c.name ? `${c.number} (${c.name.slice(0, 18)})` : c.number, c.calls]);
      if (dedup.length > 0) {
        return { entityCount: Math.max(counts.size, cdrIntel.top_contacts.length), topParties: dedup };
      }
    }

    const sortedParties = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      entityCount: counts.size,
      topParties: sortedParties,
    };
  }, [events, files, cdrIntel]);

  // Key anomaly plain-English labels (top 3 alerts, clickable to jump to proof)
  const keyAnomalies = useMemo(() => {
    const alerts = findings.filter((f) => f.is_alert);
    const list = (alerts.length > 0 ? alerts : findings).slice(0, 3);
    return list.map((f) => ({ id: f.finding_id, title: humanizeFinding(f).title }));
  }, [findings]);

  const handleDropSampleClue = async (fileName: string) => {
    if (!onUploadFiles || busy || droppingClue) return;
    setDroppingClue(fileName);
    setClueError(null);
    try {
      const res = await fetch(`/case_data/${encodeURIComponent(fileName)}`);
      if (!res.ok) throw new Error(`Could not load sample clue (${res.status})`);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: blob.type || "application/octet-stream" });
      await onUploadFiles([file]);
    } catch (err) {
      setClueError(err instanceof Error ? err.message : "Failed to load sample clue.");
    } finally {
      setDroppingClue(null);
    }
  };

  // Brief text for one-click Copy Brief
  const briefText = useMemo(() => {
    const keyParties = topParties
      .slice(0, 3)
      .map(([name, count]) => `${name} (${count} records)`)
      .join(", ");
    const linkFindings = findings.filter((f) =>
      [
        "SHARED_CONTACT_LINK",
        "SHARED_IMEI_LINK",
        "CO_LOCATED_TOWER_LINK",
        "CALL_BEFORE_TXN_LINK",
        "POSSIBLE_AMOUNT_MATCH",
      ].includes(f.category)
    );
    const linksBlock =
      linkFindings.length > 0
        ? [
            `Cross-Evidence Links (${linkFindings.length}):`,
            ...linkFindings.slice(0, 4).map((f) => `- ${f.category}: ${f.summary}`),
          ]
        : [];
    return [
      `INVESTIGATOR CASE BRIEF (AUTO-GENERATED FROM EVIDENCE)`,
      `Case ${data.case_id}: ${files.length} vaulted file(s) containing ${events.length} indexed record(s), ${entityCount} linked entity/contact(s), and ${alertCount} alert(s) requiring officer review.`,
      keyParties
        ? `Key Number(s) / Party(ies) of Interest (highest activity — verify subscriber KYC before attributing fault): ${keyParties}.`
        : "Key Number(s) / Party(ies) of Interest: None extracted yet.",
      `Key anomalies to verify: ${keyAnomalies.map((a) => a.title).join(" · ") || "None flagged yet."}`,
      ...linksBlock,
      `Recommended next step: Review and Confirm/Reject findings in Evidence & Review to seal the BSA Sec. 63(4) hash chain.`,
    ].join("\n");
  }, [data.case_id, files.length, events.length, entityCount, alertCount, topParties, keyAnomalies, findings]);

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(briefText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Compute simple count indicator per story stage from events/findings keywords
  const stageCounts = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0];
    events.forEach((ev) => {
      const txt = `${ev.event_type} ${ev.raw_excerpt}`.toLowerCase();
      if (txt.includes("call") || txt.includes("hello") || txt.includes("hi ")) counts[0] += 1;
      else if (txt.includes("kyc") || txt.includes("bank") || txt.includes("officer")) counts[1] += 1;
      else if (txt.includes("otp") || txt.includes("pin") || txt.includes("urgent")) counts[2] += 1;
      else if (ev.amount_inr || ev.utr_ref || txt.includes("upi") || txt.includes("rs")) counts[3] += 1;
    });
    findings.forEach((f) => {
      const cat = f.category.toUpperCase();
      if (cat.includes("TAMPER") || cat.includes("CONTRADICTION") || cat.includes("INVOICE")) {
        counts[4] += 1;
      } else if (cat.includes("GAP") || cat.includes("MISSING") || cat.includes("SPLICE") || cat.includes("TZ")) {
        counts[5] += 1;
      } else if (cat.includes("MONEY") || cat.includes("UTR")) {
        counts[3] += 1;
      }
    });
    return counts;
  }, [events, findings]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Full Auto-Generated INVESTIGATOR CASE BRIEF at start of case */}
      <section className="rounded-lg border border-[#BFD3E6] bg-[#E5EEF6]/65 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-4xl">
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0B1F3B]">
              Investigator Case Brief (Auto-Generated From Evidence)
            </p>
            <div className="mt-3 flex flex-col gap-2 text-sm leading-relaxed text-[#223854]">
              <p>
                Case <strong className="font-mono text-[#0B1F3B]">{data.case_id}</strong>:{" "}
                <strong className="text-[#0B1F3B]">{files.length}</strong> vaulted file(s) containing{" "}
                <strong className="text-[#0B1F3B]">{events.length}</strong> indexed record(s),{" "}
                <strong className="text-[#0B1F3B]">{entityCount}</strong> linked entity/contact(s),
                and <strong className="text-[#940400]">{alertCount}</strong> alert(s) requiring
                officer review.
              </p>
              {topParties.length > 0 && (
                <p>
                  <strong className="font-semibold text-[#0B1F3B]">
                    Key Number(s) / Party(ies) of Interest
                  </strong>{" "}
                  (highest activity — verify subscriber KYC before attributing fault):{" "}
                  {topParties
                    .slice(0, 3)
                    .map(([name, count]) => `${name} (${count} records)`)
                    .join(", ")}
                  .
                </p>
              )}
              <p>
                <strong className="font-semibold text-[#0B1F3B]">Key anomalies to verify:</strong>{" "}
                {keyAnomalies.length > 0 ? (
                  keyAnomalies.map((a, idx) => (
                    <React.Fragment key={a.id}>
                      {idx > 0 && " · "}
                      {onJumpToProblem ? (
                        <button
                          type="button"
                          onClick={() => onJumpToProblem(a.id)}
                          className="underline decoration-[#0B1F3B]/35 underline-offset-2 hover:text-[#940400]"
                        >
                          {a.title}
                        </button>
                      ) : (
                        a.title
                      )}
                    </React.Fragment>
                  ))
                ) : (
                  "None flagged yet."
                )}
              </p>
              <p>
                <strong className="font-semibold text-[#0B1F3B]">Recommended next step:</strong>{" "}
                Review and Confirm/Reject findings in Evidence &amp; Review to seal the BSA Sec.
                63(4) hash chain (audit chain currently{" "}
                <strong className={data.audit_chain_valid ? "text-[#0B1F3B]" : "text-[#940400]"}>
                  {data.audit_chain_valid ? "valid" : "tampered"}
                </strong>
                ).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-2 rounded-md border border-[#BFD3E6] bg-[#F4F1EA] px-4 text-xs font-semibold text-[#0B1F3B] transition-colors hover:bg-[#0B1F3B] hover:text-[#F4F1EA]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Brief copied" : "Copy Brief"}</span>
          </button>
        </div>

        {/* 4 KPI Pills */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {[
            { value: files.length, label: "Files" },
            { value: events.length, label: "Events" },
            { value: alertCount, label: "Alerts" },
            { value: entityCount, label: "Entities" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`inline-flex items-baseline gap-2 rounded-md border px-3.5 py-2 ${
                kpi.label === "Alerts" && kpi.value > 0
                  ? "border-[#940400]/45 bg-[#F9E6E5]"
                  : "border-[#BFD3E6] bg-[#F4F1EA]"
              }`}
            >
              <span
                className={`font-mono text-base font-bold tabular-nums ${
                  kpi.label === "Alerts" && kpi.value > 0 ? "text-[#940400]" : "text-[#0B1F3B]"
                }`}
              >
                {kpi.value}
              </span>
              <span className="text-xs font-semibold text-[#223854]">{kpi.label}</span>
            </div>
          ))}
        </div>
        {/* Hidden upload input for quick Step 1 evidence intake */}
        {onUploadFiles && (
          <input
            ref={uploadRef}
            type="file"
            multiple
            accept=".csv,.tsv,.xlsx,.xls,.ods,.txt,.pdf,.docx,.eml,.json,.jsonl,.xml,.zip,.jpg,.jpeg,.png,.webp,.bmp,.wav,.mp4,.mov,.webm"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void onUploadFiles(Array.from(e.target.files));
              e.target.value = "";
            }}
          />
        )}

        {/* Empty-case Quick Start: Upload + 1-by-1 Progressive Story Clues */}
        {files.length === 0 && onUploadFiles && (
          <div className="mt-5 rounded-md border border-dashed border-[#0B1F3B]/35 bg-[#F4F1EA] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#0B1F3B]">
                  Case vault is empty — upload your first evidence file or drop sample clues 1-by-1
                </p>
                <p className="mt-0.5 text-[11px] text-[#455972]">
                  Supports CDR/Bank Excel (.xlsx/.xls/.ods), CSV/TSV, IPDR, SDR, Tower Dump, NCRP, WhatsApp/Telegram, PDF, DOCX, EML, ZIP, JPG/PNG, WAV, MP4.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => uploadRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0B1F3B] px-3.5 text-xs font-semibold text-[#F4F1EA] hover:bg-[#14325B] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{busy ? "Uploading…" : "Upload Evidence"}</span>
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {PROGRESSIVE_CLUES.map((clue) => (
                <button
                  key={clue.file}
                  type="button"
                  disabled={busy || Boolean(droppingClue)}
                  onClick={() => void handleDropSampleClue(clue.file)}
                  className="inline-flex items-center gap-1 rounded border border-[#BFD3E6] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#0B1F3B] hover:border-[#0B1F3B] hover:bg-[#E5EEF6] disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  <span>{droppingClue === clue.file ? "Adding…" : clue.label}</span>
                </button>
              ))}
            </div>
            {clueError && <p className="mt-2 text-xs font-medium text-[#940400]">{clueError}</p>}
          </div>
        )}
      </section>

      {/* Police CDR Deep Intelligence Panel (4-tab multi-sheet CDR view) */}
      {cdrIntel && (
        <section className="rounded-lg border-[1.5px] border-[#BFD3E6] bg-[#FFFFFF] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#BFD3E6] pb-2.5">
            <div>
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#0B1F3B]">
                Police CDR Deep Intelligence (Multi-Sheet)
              </h2>
              {cdrIntel.has_duplicate_raw_and_corrected && (
                <p className="mt-0.5 text-[11px] text-[#940400]">
                  Workbook contains both OriginalSheet and Corrected — tables below use deduplicated pre-aggregated sheets.
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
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
                  className={`rounded border px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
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
            <div className="flex flex-col gap-2.5">
              {cdrIntel.imei_timeline.length > 1 && (
                <div className="rounded-md border border-[#940400]/35 bg-[#F9E6E5] px-3 py-1.5 text-[11px] font-medium text-[#940400]">
                  Handset / SIM switch alert: {cdrIntel.imei_timeline.length} unique IMEIs observed — verify CAF / KYC for both devices and SIM profiles under BNSS s. 94.
                </div>
              )}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {cdrIntel.imei_timeline.map((it) => (
                  <div key={it.imei} className="rounded-md border border-[#940400]/25 bg-[#F4F1EA] p-3">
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
                  <div key={cir.circle} className="flex items-center gap-2 rounded border border-[#BFD3E6]/70 bg-[#F4F1EA]/60 px-2.5 py-1.5">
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
                  <div key={loc.cell_id} className="rounded-md border border-[#BFD3E6] bg-[#F4F1EA]/60 p-2.5">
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
        </section>
      )}

      {/* 6-Stage Case Story Arc Strip */}
      <section aria-labelledby="story-arc-heading">
        <h2
          id="story-arc-heading"
          className="mb-3 font-mono text-xs font-bold uppercase tracking-wider text-[#0B1F3B]"
        >
          Case Story Arc
        </h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          {STORY_STAGES.map((stage, idx) => {
            const count = stageCounts[idx] ?? 0;
            return (
              <button
                key={stage.step}
                type="button"
                onClick={onOpenEvidence}
                className="flex flex-col items-start rounded-lg border-[1.5px] border-[#BFD3E6] bg-[#F4F1EA] p-3.5 text-left transition-colors hover:bg-[#BFD3E6]/60"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-sm bg-[#0B1F3B] font-mono text-[11px] font-bold text-[#F4F1EA]">
                    {stage.step}
                  </span>
                  {count > 0 && (
                    <span className="rounded border border-[#BFD3E6] bg-[#E5EEF6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0B1F3B]">
                      {count}
                    </span>
                  )}
                </div>
                <div className="mt-2.5 text-sm font-bold leading-snug text-[#0B1F3B]">
                  {stage.title}
                </div>
                <div className="mt-1 text-xs text-[#455972]">{stage.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Short Top Active Parties Row */}
      <section
        aria-labelledby="top-parties-heading"
        className="rounded-lg border-[1.5px] border-[#BFD3E6] bg-[#F4F1EA] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="top-parties-heading"
            className="font-mono text-xs font-bold uppercase tracking-wider text-[#0B1F3B]"
          >
            Top Active Parties
          </h2>
          <span className="text-xs text-[#455972]">
            Most frequent actors &amp; transaction refs across records
          </span>
        </div>

        {topParties.length === 0 ? (
          <p className="mt-3 text-sm text-[#455972]">
            No party identifiers extracted yet. Upload CDR, chat, or bank CSV files to populate.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {topParties.map(([party, count]) => (
              <span
                key={party}
                className="inline-flex items-center gap-2 rounded-md border-[1.5px] border-[#BFD3E6] bg-[#E5EEF6] px-3 py-1.5 font-mono text-xs font-medium text-[#0B1F3B]"
              >
                <span className="max-w-[180px] truncate">{party}</span>
                <span className="rounded bg-[#0B1F3B] px-1.5 py-0.5 text-[10px] font-bold text-[#F4F1EA] tabular-nums">
                  {count}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Single Primary CTA */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onOpenEvidence}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#0B1F3B] px-5 text-sm font-semibold text-[#F4F1EA] transition-colors hover:bg-[#14325B]"
        >
          <span>Next: 2. Evidence (Files, Entities &amp; Problems)</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
