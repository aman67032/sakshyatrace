import type { EvidenceFile, Finding, TimelineEvent } from "@/lib/types";

export type DataCategoryId =
  | "FINANCIAL"
  | "COMMS"
  | "DOCUMENTS"
  | "IMAGES"
  | "MEDIA"
  | "GRID_REF";

export const DATA_CATEGORY_META: Record<
  DataCategoryId,
  { label: string; order: number; badgeClass: string }
> = {
  FINANCIAL: {
    label: "Financial",
    order: 0,
    badgeClass: "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]",
  },
  COMMS: {
    label: "Comms & CDR",
    order: 1,
    badgeClass: "border-[#BFD3E6] bg-[#BFD3E6] text-[#0B1F3B]",
  },
  DOCUMENTS: {
    label: "Documents",
    order: 2,
    badgeClass: "border-[#991b1b]/30 bg-[#fef2f2] text-[#991b1b]",
  },
  IMAGES: {
    label: "Images",
    order: 3,
    badgeClass: "border-[#BFD3E6] bg-[#E5EEF6] text-[#0B1F3B]",
  },
  MEDIA: {
    label: "Audio & Video",
    order: 4,
    badgeClass: "border-[#94a3b8] bg-[#BFD3E6] text-[#0B1F3B]",
  },
  GRID_REF: {
    label: "Grid Logs",
    order: 5,
    badgeClass: "border-[#BFD3E6] bg-[#F4F1EA] text-[#223854]",
  },
};

export function getDataCategory(sourceType: EvidenceFile["source_type"]): DataCategoryId {
  switch (sourceType) {
    case "BANK_CSV":
      return "FINANCIAL";
    case "CDR_CSV":
    case "WHATSAPP_TXT":
      return "COMMS";
    case "PDF_DOC":
      return "DOCUMENTS";
    case "IMAGE":
      return "IMAGES";
    case "AUDIO_WAV":
    case "VIDEO_MP4":
      return "MEDIA";
    case "GRID_LOG":
    default:
      return "GRID_REF";
  }
}

export interface FileDateSummary {
  earliestIso: string | null;
  earliestMs: number | null;
  latestIso: string | null;
  tzConfidence: "EXACT" | "AMBIGUOUS" | "MISSING";
  eventCount: number;
}

export function buildFileDateMap(events: TimelineEvent[]): Map<string, FileDateSummary> {
  const map = new Map<string, FileDateSummary>();
  for (const ev of events) {
    const existing = map.get(ev.file_id) ?? {
      earliestIso: null,
      earliestMs: null,
      latestIso: null,
      tzConfidence: "MISSING" as const,
      eventCount: 0,
    };
    existing.eventCount += 1;

    if (ev.ts_utc) {
      const ms = Date.parse(ev.ts_utc);
      if (Number.isFinite(ms)) {
        if (existing.earliestMs === null || ms < existing.earliestMs) {
          existing.earliestMs = ms;
          existing.earliestIso = ev.ts_utc;
        }
        if (existing.latestIso === null || ms > Date.parse(existing.latestIso)) {
          existing.latestIso = ev.ts_utc;
        }
        if (ev.tz_confidence === "EXACT") {
          existing.tzConfidence = "EXACT";
        } else if (existing.tzConfidence === "MISSING") {
          existing.tzConfidence = "AMBIGUOUS";
        }
      }
    } else if (existing.tzConfidence === "MISSING" && ev.ts_raw) {
      existing.tzConfidence = "AMBIGUOUS";
    }
    map.set(ev.file_id, existing);
  }
  return map;
}

export function formatEvidenceDate(
  iso: string | null | undefined,
  tz: "IST" | "UTC"
): string {
  if (!iso) return "Undated";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Undated";
  return (
    d.toLocaleString("en-IN", {
      timeZone: tz === "IST" ? "Asia/Kolkata" : "UTC",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: tz === "IST",
    }) + (tz === "IST" ? " IST" : " UTC")
  );
}

export function formatEvidenceDayKey(
  iso: string | null | undefined,
  tz: "IST" | "UTC"
): string {
  if (!iso) return "Undated / Unverified";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Undated / Unverified";
  return d.toLocaleDateString("en-IN", {
    timeZone: tz === "IST" ? "Asia/Kolkata" : "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function getFindingTimestampMs(
  finding: Finding,
  fileDates: Map<string, FileDateSummary>
): number | null {
  const m = finding.metadata || {};
  const metaIso =
    typeof m.matched_start_iso === "string"
      ? m.matched_start_iso
      : typeof m.timestamp_utc === "string"
        ? m.timestamp_utc
        : null;
  if (metaIso) {
    const ms = Date.parse(metaIso);
    if (Number.isFinite(ms)) return ms;
  }
  let best: number | null = null;
  for (const ptr of finding.evidence_pointers) {
    const fd = fileDates.get(ptr.file_id);
    if (fd && fd.earliestMs !== null) {
      if (best === null || fd.earliestMs < best) best = fd.earliestMs;
    }
  }
  return best;
}
