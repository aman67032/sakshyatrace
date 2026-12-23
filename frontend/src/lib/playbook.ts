import type { Finding, TimelineEvent } from "@/lib/types";

export interface PlaybookStageHit {
  stage_id: string;
  label: string;
  status: "OBSERVED" | "NOT_OBSERVED_IN_SUPPLIED_FILES";
  hit_count: number;
  evidence_samples: Array<{
    event_id?: string;
    finding_id?: string;
    file_id?: string;
    locator?: string;
    ts_utc?: string | null;
    raw_excerpt: string;
  }>;
}

export interface ScamPlaybookSummary {
  playbook_name: string;
  stages_matched: number;
  stages_total: number;
  coverage_ratio: number;
  stages: PlaybookStageHit[];
}

const DIGITAL_ARREST_STAGES: Array<{
  stage_id: string;
  label: string;
  pattern: RegExp;
}> = [
  {
    stage_id: "FIRST_CONTACT",
    label: "1. First Contact",
    pattern: /\b(courier|fedex|customs|parcel|trai|telecom|sim\s+block|notice)\b/i,
  },
  {
    stage_id: "AUTHORITY_CLAIM",
    label: "2. Authority Claim",
    pattern: /\b(cbi|police|inspector|ed\b|rbi|ncb|supreme\s+court|cyber\s+cell|warrant|fir\b)\b/i,
  },
  {
    stage_id: "ISOLATION_HOLD",
    label: "3. Isolation Hold",
    pattern: /\b(video\s+call|stay\s+on\s+call|do\s+not\s+disconnect|don't\s+tell|confidential|digital\s+arrest)\b/i,
  },
  {
    stage_id: "COERCION_THREAT",
    label: "4. Threat / Coercion",
    pattern: /\b(arrest|jail|money\s+laundering|freeze|seize|court\s+order|non[- ]bailable|urgent)\b/i,
  },
  {
    stage_id: "PAYMENT_DEMAND",
    label: "5. Payment Demand",
    pattern: /\b(transfer|upi|utr|verification\s+account|rbi\s+account|bail|settlement|peti|khoka|₹|inr|rs\.?)\b/i,
  },
  {
    stage_id: "EVIDENCE_DELETION",
    label: "6. Deletion / Gap",
    pattern: /\b(delete|clear\s+chat|erase|this\s+message\s+was\s+deleted)\b/i,
  },
];

export function reconstructScamPlaybookClient(
  events: TimelineEvent[],
  findings: Finding[]
): ScamPlaybookSummary {
  const stages: PlaybookStageHit[] = [];
  let matchedCount = 0;

  for (const stage of DIGITAL_ARREST_STAGES) {
    const hits: PlaybookStageHit["evidence_samples"] = [];
    for (const ev of events) {
      if (stage.pattern.test(ev.raw_excerpt || "")) {
        hits.push({
          event_id: ev.event_id,
          file_id: ev.file_id,
          locator: ev.source_locator,
          ts_utc: ev.ts_utc,
          raw_excerpt: (ev.raw_excerpt || "").slice(0, 160),
        });
      }
    }
    if (stage.stage_id === "EVIDENCE_DELETION" && hits.length === 0) {
      for (const f of findings) {
        if (f.category === "TIMELINE_GAP") {
          hits.push({
            finding_id: f.finding_id,
            locator: "timeline:gap",
            raw_excerpt: (f.summary || "").slice(0, 160),
          });
        }
      }
    }
    if (stage.stage_id === "PAYMENT_DEMAND" && hits.length === 0) {
      for (const ev of events) {
        if (ev.event_type === "BANK_TX" || ev.event_type === "PAYMENT_TRANSFER" || ev.utr_ref) {
          hits.push({
            event_id: ev.event_id,
            file_id: ev.file_id,
            locator: ev.source_locator,
            ts_utc: ev.ts_utc,
            raw_excerpt: (ev.raw_excerpt || "").slice(0, 160),
          });
        }
      }
    }

    if (hits.length > 0) {
      matchedCount += 1;
      stages.push({
        stage_id: stage.stage_id,
        label: stage.label,
        status: "OBSERVED",
        hit_count: hits.length,
        evidence_samples: hits.slice(0, 3),
      });
    } else {
      stages.push({
        stage_id: stage.stage_id,
        label: stage.label,
        status: "NOT_OBSERVED_IN_SUPPLIED_FILES",
        hit_count: 0,
        evidence_samples: [],
      });
    }
  }

  return {
    playbook_name: "Digital Arrest / Authority-Impersonation Playbook",
    stages_matched: matchedCount,
    stages_total: DIGITAL_ARREST_STAGES.length,
    coverage_ratio: Number((matchedCount / DIGITAL_ARREST_STAGES.length).toFixed(2)),
    stages,
  };
}

export interface StoryClueStep {
  step: number;
  fileName: string;
  title: string;
  hint: string;
}

export const STORY_CLUE_STEPS: StoryClueStep[] = [
  {
    step: 1,
    fileName: "whatsapp_chat.txt",
    title: "Complainant WhatsApp Export",
    hint: "Extracts initial scammer threats, UTR4288109921 claim & '2 peti' slang.",
  },
  {
    step: 2,
    fileName: "receipt_forged_45k.pdf",
    title: "Suspect Payment Receipt PDF",
    hint: "Detects Canva metadata tamper & logs ₹45,000 UTR claim.",
  },
  {
    step: 3,
    fileName: "bank_statement.csv",
    title: "Bank Nodal Statement CSV",
    hint: "Unlocks ₹45,000 vs ₹4,500 CONTRADICTION across Chat + PDF + Bank.",
  },
  {
    step: 4,
    fileName: "telecom_cdr.csv",
    title: "Telecom CDR Call Log CSV",
    hint: "Unlocks 3.8h deleted-chat TIMELINE_GAP spanning voice calls & ₹80k IMPS.",
  },
  {
    step: 5,
    fileName: "real_whu_spliced_call.wav",
    title: "Stripped Call Recording WAV",
    hint: "Flags 50/100 Hz ENF splice cut near 91.0s.",
  },
  {
    step: 6,
    fileName: "real_grid_ref_whu.csv",
    title: "50 Hz Grid Reference Log CSV",
    hint: "Recovers exact blind recording timestamp via Pearson-r.",
  },
];
