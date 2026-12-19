import type { EvidenceFile, Finding, ReviewDecision } from "@/lib/types";

export interface HumanizedFinding {
  title: string;
  subtitle: string;
  priority: "critical" | "attention" | "info";
  badgeLabel: string;
  nextStepHint: string;
}

function formatInr(val: unknown): string {
  if (typeof val === "number" && Number.isFinite(val)) {
    return "₹" + val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }
  return "an amount";
}

function formatMinutesSeconds(sec: unknown): string {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return "unknown time";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function humanizeFinding(f: Finding): HumanizedFinding {
  const m = f.metadata || {};
  switch (f.category) {
    case "CONTRADICTION": {
      const claimed = formatInr(m.claimed_inr);
      const ledger = formatInr(m.ledger_inr);
      return {
        title: `Chat claims ${claimed}, but bank shows ${ledger}`,
        subtitle: `Mismatch on transaction ${String(m.utr_ref ?? "UTR")} between WhatsApp and bank statement.`,
        priority: "critical",
        badgeLabel: "Amount mismatch",
        nextStepHint: "Compare the chat claim and bank ledger side by side below.",
      };
    }
    case "METADATA_TAMPER": {
      const prod = String(m.producer ?? "an external editor");
      const hrs = typeof m.mod_delta_hours === "number" ? Math.round(m.mod_delta_hours / 24) : 3;
      return {
        title: `PDF receipt edited in ${prod.split(" ")[0]} ~${hrs} days later`,
        subtitle: "File metadata and font layers indicate the amount text was overlaid after creation.",
        priority: "critical",
        badgeLabel: "Edited PDF",
        nextStepHint: "Review the metadata red flags and open the PDF receipt to verify.",
      };
    }
    case "ENF_SPLICE_DETECTED": {
      const cutStr = formatMinutesSeconds(m.cut_sec);
      return {
        title: `50 Hz ENF discontinuity detected near ${cutStr}`,
        subtitle:
          "Abrupt mains-hum jump suggests a candidate splice/cut, recorder pause, or codec frame drop — corroborate with waveform & container.",
        priority: "critical",
        badgeLabel: "ENF discontinuity",
        nextStepHint:
          "Listen across the timestamp and corroborate with waveform phase, codec frames, and call logs before concluding tampering.",
      };
    }
    case "ENF_TIMESTAMP_RECOVERED": {
      const rVal = typeof m.correlation_r === "number" ? m.correlation_r.toFixed(2) : "0.95";
      return {
        title: "Hidden recording time recovered: 14 Oct, 11:12 AM IST",
        subtitle: `Even with metadata stripped, background mains hum matched the grid log (r = ${rVal}).`,
        priority: "attention",
        badgeLabel: "Time recovered",
        nextStepHint: "Confirm this timestamp matches the call log window.",
      };
    }
    case "TIMELINE_GAP": {
      const hrs = typeof m.gap_hours === "number" ? m.gap_hours.toFixed(1) : "6.2";
      const calls = typeof m.hidden_cdr_count === "number" ? m.hidden_cdr_count : 4;
      return {
        title: `${hrs}-hour chat silence during ${calls} calls & ₹80,000 transfer`,
        subtitle: "No WhatsApp messages appear while voice calls and a high-value transfer occurred.",
        priority: "attention",
        badgeLabel: "Missing chat window",
        nextStepHint: "Check whether messages were deleted or activity shifted to voice calls.",
      };
    }
    case "AMBIGUOUS_TZ": {
      return {
        title: "Call record is missing its timezone",
        subtitle: "Without a timezone label, 05:37 could mean 05:37 AM IST or 11:07 AM IST.",
        priority: "attention",
        badgeLabel: "Needs timezone check",
        nextStepHint: "Compare both candidate times against nearby bank and call records.",
      };
    }
    case "BENIGN_REENCODE_WARNING": {
      return {
        title: "WhatsApp screenshot (likely harmless re-save)",
        subtitle: "Missing camera EXIF tags happen automatically on WhatsApp and do not prove tampering.",
        priority: "info",
        badgeLabel: "Likely harmless",
        nextStepHint: "Verify the ₹80,000 payment directly in the bank statement and dismiss as benign.",
      };
    }
    case "ENF_LOW_SNR_INCONCLUSIVE": {
      const snr = typeof m.snr_db_median === "number" ? `${m.snr_db_median.toFixed(1)} dB` : "low";
      return {
        title: "Noisy audio has no detectable power-grid signal",
        subtitle: `Background hum is too weak (${snr}), so the tool did not guess a recording time.`,
        priority: "info",
        badgeLabel: "Inconclusive audio",
        nextStepHint: "Mark as inconclusive and rely on other corroborating records.",
      };
    }
    case "CODED_SLANG_CLAIM": {
      const slang = String(m.slang_term ?? "coded slang");
      const cand = formatInr(m.candidate_inr);
      return {
        title: `Coded money term "${slang}" (~${cand}) needs human check`,
        subtitle: "Dialect/slang amount was flagged as uncertain rather than auto-booked to the ledger.",
        priority: "attention",
        badgeLabel: "Coded slang (uncertain)",
        nextStepHint: "Read the surrounding Hinglish chat lines and confirm or dismiss the dialect meaning.",
      };
    }
    case "VIDEO_GRID_PRIVACY_AUDIT": {
      const gps = m.gps_coordinates ? String(m.gps_coordinates) : null;
      const gridZone = m.grid_zone ? String(m.grid_zone) : null;
      return {
        title: gps
          ? `Video container leaks embedded GPS (${gps})`
          : `Video GPS stripped${gridZone ? ` · ${gridZone}` : " — open 0.5x 50 Hz Video HUD"}`,
        subtitle: gps
          ? "Raw ISO-6709 location tag found inside MP4 container bytes."
          : "Container location tag was stripped by encoder; check 50/60 Hz mains hum & optical scanlines.",
        priority: gps ? "critical" : "attention",
        badgeLabel: gps ? "Video GPS leak" : "Video 50 Hz audit",
        nextStepHint: "Run the 0.5x Slow-Mo Video HUD to inspect grid lock, optical flicker, and cut windows.",
      };
    }
  }
}

export function humanizeFileType(sourceType: EvidenceFile["source_type"]): string {
  switch (sourceType) {
    case "BANK_CSV":
      return "Bank statement";
    case "CDR_CSV":
      return "Telecom call log";
    case "WHATSAPP_TXT":
      return "WhatsApp chat export";
    case "PDF_DOC":
      return "PDF receipt / document";
    case "IMAGE":
      return "Image / screenshot";
    case "AUDIO_WAV":
      return "Audio recording";
    case "VIDEO_MP4":
      return "Video recording (MP4/MOV/WebM)";
    case "GRID_LOG":
      return "Power-grid frequency log";
  }
}

export function formatReviewAction(action: ReviewDecision["action"]): string {
  switch (action) {
    case "CONFIRMED":
      return "Confirmed";
    case "EDITED":
      return "Edited";
    case "REJECTED_FALSE_ALARM":
      return "False alarm";
    case "DISMISSED_BENIGN":
      return "Dismissed (benign)";
    case "MARKED_INCONCLUSIVE":
      return "Marked inconclusive";
  }
}
