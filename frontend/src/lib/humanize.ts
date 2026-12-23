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
    case "AI_PROVENANCE_INDICATOR": {
      const signals = Array.isArray(m.ai_signals) ? (m.ai_signals as string[]) : [];
      return {
        title: "Generative AI / C2PA marker detected",
        subtitle:
          signals.length > 0
            ? `${signals.join(" · ")}. Metadata indicates AI generation or editing — corroborate against original source and bank records.`
            : "Embedded provenance bytes indicate AI generation or editing.",
        priority: "attention",
        badgeLabel: "AI Provenance",
        nextStepHint: "Request the original device file and verify any transaction UTR against the bank CSV.",
      };
    }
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
      const isImage = f.finding_id.startsWith("FND-IMG-") || f.evidence_pointers.some((p) => p.locator.startsWith("image:"));
      const spoofReasons = Array.isArray(m.spoof_reasons) ? (m.spoof_reasons as string[]) : [];
      const prod = (m.producer ? String(m.producer) : isImage ? "an image editor" : "an external editor")
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\+$/, "");
      const hrs = typeof m.mod_delta_hours === "number" ? Math.round(m.mod_delta_hours / 24) : null;
      const isBitstreamSpoof = isImage && prod === "Non-WhatsApp JPEG Encoder" && spoofReasons.length > 0;
      return {
        title: isBitstreamSpoof
          ? "WhatsApp filename alibi contradicted by JPEG bitstream"
          : isImage
            ? `Image header contains ${prod.split(" ")[0]} edit signature`
            : `PDF receipt edited in ${prod.split(" ")[0]}${hrs !== null ? ` ~${hrs} days later` : ""}`,
        subtitle: isBitstreamSpoof
          ? `${spoofReasons.join(" · ")}. Genuine WhatsApp photo transcodes emit 4:2:0 JFIF compression.`
          : isImage
            ? "Header XMP/EXIF/IRB bytes show an editing tool signature (Photoshop, GIMP, Canva, or 8BIM)."
            : "File metadata and font layers indicate the document was modified after creation.",
        priority: "critical",
        badgeLabel: isBitstreamSpoof ? "Spoofed WA container" : isImage ? "Edited image" : "Edited PDF",
        nextStepHint: "Inspect DQT/subsampling parameters and cross-check any payment UTR against the bank CSV.",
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
      const rVal = typeof m.correlation_r === "number" ? m.correlation_r.toFixed(2) : null;
      const iso = typeof m.matched_start_iso === "string" ? m.matched_start_iso : null;
      if (!iso) {
        const gridHz = typeof m.grid_family_hz === "number" ? `${m.grid_family_hz} Hz` : "50/60 Hz";
        return {
          title: `Continuous ${gridHz} mains hum detected (no splices)`,
          subtitle: "Upload a reference power-grid log CSV to recover the exact recording timestamp.",
          priority: "info",
          badgeLabel: "Hum detected",
          nextStepHint: "Pair this audio with a reference grid CSV for timestamp matching.",
        };
      }
      let formattedTime = "matched grid window";
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        formattedTime =
          d.toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
          }) + " IST";
      }
      return {
        title: `Hidden recording time recovered: ${formattedTime}`,
        subtitle: `Even with metadata stripped, background mains hum matched the grid log${rVal ? ` (r = ${rVal})` : ""}.`,
        priority: "attention",
        badgeLabel: "Time recovered",
        nextStepHint: "Confirm this timestamp matches the call log window.",
      };
    }
    case "TIMELINE_GAP": {
      const hrs = typeof m.gap_hours === "number" ? m.gap_hours.toFixed(1) : "6.2";
      const calls = typeof m.hidden_cdr_count === "number" ? m.hidden_cdr_count : 4;
      const amt = typeof m.gap_amount_inr === "number" ? ` & ${formatInr(m.gap_amount_inr)} transfer` : "";
      return {
        title: `${hrs}-hour chat silence during ${calls} calls${amt}`,
        subtitle: "No WhatsApp messages appear while voice calls and transfers occurred.",
        priority: "attention",
        badgeLabel: "Missing chat window",
        nextStepHint: "Check whether messages were deleted or activity shifted to voice calls.",
      };
    }
    case "AMBIGUOUS_TZ": {
      if (f.finding_id.startsWith("FND-TZ-BULK-")) {
        const cnt = typeof m.missing_tz_rows === "number" ? m.missing_tz_rows : 0;
        const sheet = typeof m.sheet_name === "string" ? ` (${m.sheet_name})` : "";
        return {
          title: `${cnt} call records${sheet} are missing timezone metadata`,
          subtitle: "Without explicit UTC/IST offsets, local vs. UTC interpretation shifts timestamps by 5h 30m.",
          priority: "attention",
          badgeLabel: "Needs timezone check",
          nextStepHint: "Confirm IST with the telecom operator header before locking the timeline.",
        };
      }
      const rawTs =
        typeof m.ts_raw === "string"
          ? m.ts_raw
          : typeof m.raw_ts === "string"
            ? m.raw_ts
            : null;
      return {
        title: "Call record is missing its timezone",
        subtitle: rawTs
          ? `Timestamp "${rawTs}" lacks a UTC/IST offset, creating a 5h 30m ambiguity.`
          : "Without a timezone label, local vs. UTC interpretation shifts the call by 5h 30m.",
        priority: "attention",
        badgeLabel: "Needs timezone check",
        nextStepHint: "Compare both candidate times against nearby bank and call records.",
      };
    }
    case "BENIGN_REENCODE_WARNING": {
      if (f.finding_id.startsWith("FND-WB-SHEETS-")) {
        const cnt = typeof m.sheet_count === "number" ? m.sheet_count : 1;
        return {
          title: `Excel workbook detected: ${cnt} sheet${cnt === 1 ? "" : "s"} analyzed`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Multi-sheet Excel",
          nextStepHint: "Inspect individual sheet findings, extracted IMEIs, contacts, and UTR links inside the Evidence Board.",
        };
      }
      if (f.finding_id.startsWith("FND-CDR-SUM-")) {
        const calls = typeof m.total_calls === "number" ? m.total_calls : 0;
        const contacts = typeof m.unique_contacts === "number" ? m.unique_contacts : 0;
        const sheet = typeof m.sheet_name === "string" ? ` [${m.sheet_name}]` : "";
        return {
          title: `Telecom CDR summary${sheet}: ${calls} calls, ${contacts} contacts`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "CDR summary",
          nextStepHint: "Upload a WhatsApp export or Bank CSV into the Case Evidence Vault to cross-link silence gaps and payments.",
        };
      }
      if (f.finding_id.startsWith("FND-CDR-EMPTY-")) {
        const sheet = typeof m.sheet_name === "string" ? ` [${m.sheet_name}]` : "";
        return {
          title: `CDR sheet parsed${sheet} — 0 standard call rows`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Sheet parsed",
          nextStepHint: "Check the detected column headers in Technical Proof to confirm sheet layout.",
        };
      }
      if (f.finding_id.startsWith("FND-SHEET-SUM-")) {
        const sheet = typeof m.sheet_name === "string" ? m.sheet_name : "Sheet";
        const rows = typeof m.row_count === "number" ? m.row_count : 0;
        return {
          title: `Excel sheet indexed: ${sheet} (${rows} rows)`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Sheet summary",
          nextStepHint: "Scanned for UTR references, coded slang, and concealed-text firewall patterns.",
        };
      }
      if (f.finding_id.startsWith("FND-UPL-")) {
        return {
          title: "Evidence file vaulted & SHA-256 verified",
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Vaulted",
          nextStepHint: "Pair with other case artifacts to unlock cross-file correlation.",
        };
      }
      if (f.finding_id.startsWith("FND-ZIP-")) {
        const cnt = typeof m.member_count === "number" ? m.member_count : 0;
        return {
          title: `ZIP evidence bundle unpacked (${cnt} file${cnt === 1 ? "" : "s"})`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "ZIP bundle",
          nextStepHint: "Each extracted member retains parent ZIP SHA-256 provenance for chain-of-custody.",
        };
      }
      if (f.finding_id.startsWith("FND-IPDR_CSV-")) {
        const ips = typeof m.unique_ips === "number" ? m.unique_ips : 0;
        return {
          title: `IPDR internet log parsed (${ips} unique IP${ips === 1 ? "" : "s"})`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "IPDR log",
          nextStepHint: "Correlate NAT/public IPs and timestamps with CDRs or bank logins via BNSS s. 94.",
        };
      }
      if (f.finding_id.startsWith("FND-SDR_CSV-")) {
        const subs = typeof m.unique_targets === "number" ? m.unique_targets : 0;
        return {
          title: `SDR / CAF subscriber record parsed (${subs} subscriber${subs === 1 ? "" : "s"})`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "SDR / CAF",
          nextStepHint: "Cross-check KYC subscriber names and activation dates against top CDR contacts.",
        };
      }
      if (f.finding_id.startsWith("FND-TOWER_DUMP_CSV-")) {
        const nums = typeof m.unique_targets === "number" ? m.unique_targets : 0;
        const towers = typeof m.unique_towers === "number" ? m.unique_towers : 0;
        return {
          title: `Cell tower dump indexed (${nums} numbers · ${towers} tower${towers === 1 ? "" : "s"})`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Tower dump",
          nextStepHint: "Pair with suspect CDRs to spot co-located numbers within the same 60-min window.",
        };
      }
      if (f.finding_id.startsWith("FND-EML-")) {
        return {
          title: "Email (.eml) headers verified cleanly",
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Email (.eml)",
          nextStepHint: "Inspect attachments and cross-check any referenced UTRs against bank statements.",
        };
      }
      if (f.finding_id.startsWith("FND-SLOG-SUM-")) {
        const recs = typeof m.record_count === "number" ? m.record_count : 0;
        return {
          title: `Structured chat / JSON / XML log indexed (${recs} record${recs === 1 ? "" : "s"})`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Structured log",
          nextStepHint: "Review any AI semantic leads and cross-file contact links in the Link Graph.",
        };
      }
      if (f.finding_id.startsWith("FND-DOCX-SUM-")) {
        const chars = typeof m.char_count === "number" ? m.char_count : 0;
        return {
          title: `Word document (.docx) scanned (${chars.toLocaleString("en-IN")} chars)`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "DOCX document",
          nextStepHint: "Scanned for hidden-text firewall attacks and UTR references against bank ledgers.",
        };
      }
      const isPdf =
        f.finding_id.startsWith("FND-PDF-") ||
        f.evidence_pointers.some((p) => p.locator.startsWith("pdf:"));
      if (isPdf) {
        return {
          title: "PDF metadata looks clean (no editor/tamper tags)",
          subtitle:
            "No Photoshop, Canva, or GIMP producer signature or suspicious creation-vs-modified gap was found.",
          priority: "info",
          badgeLabel: "Likely harmless",
          nextStepHint: "Cross-check any amounts or UTRs in this PDF against your bank statement CSV.",
        };
      }
      const hasExif = Boolean(m.has_exif);
      const preWaQ1 = typeof m.estimated_pre_wa_q1 === "number" ? m.estimated_pre_wa_q1 : null;
      const q2 = typeof m.estimated_q2 === "number" ? m.estimated_q2 : null;
      const chroma = typeof m.chroma_subsampling === "string" && m.chroma_subsampling !== "N/A" ? m.chroma_subsampling : null;
      const dqtNote =
        preWaQ1 && q2
          ? ` 8×8 DCT combs recovered pre-WhatsApp compression Q1≈${preWaQ1} → Q2≈${q2} with 0 splice outliers.`
          : q2 && chroma
            ? ` JFIF bitstream (${chroma}, Q≈${q2}) matches standard messaging compression.`
            : "";
      return {
        title: hasExif
          ? "Image has intact camera EXIF metadata"
          : preWaQ1 && q2
            ? `EXIF stripped, but pre-WhatsApp Q1≈${preWaQ1} → Q2≈${q2} DCT history recovered`
            : "Image EXIF stripped (WhatsApp / screenshot — cannot verify via metadata)",
        subtitle: hasExif
          ? "Standard camera EXIF headers are present and no Photoshop/Canva/GIMP editor signature was found."
          : `WhatsApp and screenshots strip EXIF/editor tags automatically. Missing EXIF neither proves tampering nor guarantees authenticity.${dqtNote}`,
        priority: "info",
        badgeLabel: hasExif ? "EXIF intact" : preWaQ1 ? `DCT Q1≈${preWaQ1} recovered` : "Metadata stripped",
        nextStepHint:
          "Cross-check OCR amounts/UTRs against the bank statement CSV and inspect ELA + 8×8 DCT heatmaps in Quick Look.",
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
    case "UNVERIFIED_UTR": {
      const utr = String(m.utr_ref ?? "UTR");
      return {
        title: `UTR ${utr} not found in uploaded bank statement`,
        subtitle:
          "The claim references a transaction ID that does not appear in any uploaded bank CSV row — possible fabricated receipt.",
        priority: "critical",
        badgeLabel: "Missing UTR",
        nextStepHint: "Verify this reference directly on the official bank portal or statement.",
      };
    }
    case "INVOICE_MATH_MISMATCH": {
      const detail = typeof m.detail === "string" ? m.detail : "Line-item subtotal/discount/tax does not equal the printed total.";
      return {
        title: "Invoice arithmetic mismatch detected (via local OCR)",
        subtitle: detail,
        priority: "critical",
        badgeLabel: "Math mismatch",
        nextStepHint: "Compare the printed total against the original merchant invoice and bank debit.",
      };
    }
    case "PIXEL_FORENSIC_ANOMALY": {
      const isDjpeg = m.anomaly_type === "DJPEG_LAUNDERING_MISMATCH" || Boolean(m.laundered_patch);
      const q1 = typeof m.estimated_pre_wa_q1 === "number" ? m.estimated_pre_wa_q1 : null;
      const q2 = typeof m.estimated_q2 === "number" ? m.estimated_q2 : null;
      const patch = (m.laundered_patch ?? null) as
        | { x_px?: number; y_px?: number; w_px?: number; h_px?: number; effect_size_d?: number }
        | null;
      if (isDjpeg) {
        return {
          title: `Pre-WhatsApp edit indicator recovered from 8×8 DCT combs${q1 && q2 ? ` (Q1≈${q1} → Q2≈${q2})` : ""}`,
          subtitle: patch?.w_px
            ? `Even with EXIF stripped, background blocks retain Double-JPEG quantization while region (${patch.x_px},${patch.y_px}, ${patch.w_px}×${patch.h_px}) is single-compressed (d=${patch.effect_size_d}). Statistical indicator — verify visually & against bank CSV.`
            : "Localized 8×8 DCT Double-Quantization mismatch survived messaging re-compression. Statistical indicator — corroborate with bank records.",
          priority: "attention",
          badgeLabel: "DCT splice indicator",
          nextStepHint: "Open Quick Look to inspect the 8×8 DCT Double-Quantization heatmap and corroborate with bank CSV.",
        };
      }
      const clones = typeof m.clone_count === "number" ? m.clone_count : 0;
      return {
        title:
          clones > 0
            ? `Candidate pixel/clone anomaly detected (${clones} cluster${clones === 1 ? "" : "s"})`
            : "Localized ELA pixel compression outlier detected",
        subtitle:
          "Toggle the ELA heatmap inside Quick Look to inspect suspicious regions. Indicator only — not standalone proof of forgery.",
        priority: "attention",
        badgeLabel: "Pixel indicator",
        nextStepHint: "Inspect the highlighted region visually and corroborate with bank/source records.",
      };
    }
    case "AI_SEMANTIC_LEAD": {
      if (f.finding_id.startsWith("FND-CDR-IMEI-")) {
        const cnt = typeof m.unique_imei_count === "number" ? m.unique_imei_count : 2;
        return {
          title: `Multiple handsets detected (${cnt} unique IMEIs)`,
          subtitle: f.summary,
          priority: "attention",
          badgeLabel: "Multi-IMEI lead",
          nextStepHint: "Verify handset swap timing against nearby bank transfers and WhatsApp gaps.",
        };
      }
      if (f.finding_id.startsWith("FND-CDR-IMSI-")) {
        const cnt = typeof m.unique_imsi_count === "number" ? m.unique_imsi_count : 2;
        return {
          title: `Multiple SIM profiles detected (${cnt} unique IMSIs)`,
          subtitle: f.summary,
          priority: "attention",
          badgeLabel: "Multi-IMSI lead",
          nextStepHint: "Confirm SIM replacement history with the telecom service provider.",
        };
      }
      if (f.finding_id.startsWith("FND-CDR-BURST-")) {
        const peer = typeof m.top_contact === "string" ? m.top_contact : "contact";
        return {
          title: `High-frequency contact concentration: ${peer}`,
          subtitle: f.summary,
          priority: "attention",
          badgeLabel: "Contact burst",
          nextStepHint: "Check whether this frequent contact aligns with scam calls or payment timestamps.",
        };
      }
      const intent = String(m.intent_class ?? "SUSPICIOUS_INTENT").replace(/_/g, " ");
      const prob = typeof m.probability === "number" ? `${Math.round(m.probability * 100)}%` : "AI";
      return {
        title: `AI Semantic Lead: ${intent} (${prob} confidence)`,
        subtitle:
          "Flagged by the local Hinglish char/word-ngram classifier as an uncertain investigative lead — requires human verification.",
        priority: "attention",
        badgeLabel: "AI semantic lead",
        nextStepHint: "Read the surrounding chat lines and confirm or dismiss as a false alarm.",
      };
    }
    case "EVIDENCE_FIREWALL_ALERT": {
      const attack = String(m.attack_type ?? "PERCEPTION_GAP").replace(/_/g, " ");
      return {
        title: `Evidence Firewall alert: ${attack}`,
        subtitle:
          "Artifact contains content that may mislead human reviewers or automated parsers (hidden/white text, Unicode homograph, or AI-steering instructions).",
        priority: "critical",
        badgeLabel: "Firewall alert",
        nextStepHint: "Treat the raw text as untrusted data; compare visual render vs extracted stream before relying on this file.",
      };
    }
    case "MONEY_TRAIL_HOLD": {
      if (f.finding_id.startsWith("FND-BANK-SUM-")) {
        const cnt = typeof m.row_count === "number" ? m.row_count : 0;
        const sheet = typeof m.sheet_name === "string" ? ` [${m.sheet_name}]` : "";
        return {
          title: `Bank statement sheet parsed${sheet} (${cnt} transactions)`,
          subtitle: f.summary,
          priority: "info",
          badgeLabel: "Bank summary",
          nextStepHint: "Cross-check UTRs in this sheet against chats, PDFs, or the Money Trail tab.",
        };
      }
      const acct = String(m.account_id ?? "account");
      const lien = formatInr(m.suggested_lien_inr);
      return {
        title: `Suggested proportional lien on ${acct}: ${lien}`,
        subtitle:
          "Computed across FIFO, Pro-Rata, and Lowest Intermediate Balance conventions from supplied statements — indicator for officer review, not a guilt finding.",
        priority: "attention",
        badgeLabel: "Money trail hold",
        nextStepHint: "Review the hop-by-hop ledger rows and issue a targeted lien request rather than a blanket freeze.",
      };
    }
    case "MISSING_EXPECTED_EVIDENCE": {
      const expected = String(m.expected_artifact ?? "corroborating record");
      return {
        title: `Missing expected evidence: ${expected}`,
        subtitle:
          "A claim in the case file predicts a matching record that is absent from the supplied coverage window. Absence alone is not proof.",
        priority: "attention",
        badgeLabel: "Missing record",
        nextStepHint: String(m.lawful_request ?? "Request the missing bank statement / CDR / KYC under BNSS s. 94."),
      };
    }
    case "PLAYBOOK_STAGE_SIGNAL": {
      const stage = String(m.stage_label ?? "Scam stage");
      const playbook = String(m.playbook_name ?? "Fraud playbook");
      return {
        title: `${playbook}: ${stage}`,
        subtitle:
          "Multi-source event sequence aligns with a known Indian cyber-fraud modus operandi stage — verify linked sources.",
        priority: "info",
        badgeLabel: "Playbook stage",
        nextStepHint: "Check adjacent stages and missing corroboration in the Playbook view.",
      };
    }
    case "SHARED_CONTACT_LINK": {
      const phone = String(m.normalized_phone ?? "contact");
      const count = typeof m.file_count === "number" ? m.file_count : 2;
      return {
        title: `Shared contact ${phone} across ${count} evidence sources`,
        subtitle: f.summary,
        priority: "attention",
        badgeLabel: "Cross-file contact",
        nextStepHint: "Verify whether this shared number connects victim, suspect, or accomplice files.",
      };
    }
    case "SHARED_IMEI_LINK": {
      const imei = String(m.imei ?? "device");
      return {
        title: `Shared handset IMEI ${imei} linked across records`,
        subtitle: f.summary,
        priority: "critical",
        badgeLabel: "Shared IMEI",
        nextStepHint: "Same physical phone across different SIMs or targets warrants SDR/KYC verification.",
      };
    }
    case "CO_LOCATED_TOWER_LINK": {
      const tower = String(m.tower_id ?? "cell tower");
      return {
        title: `Co-located targets at tower ${tower}`,
        subtitle: f.summary,
        priority: "attention",
        badgeLabel: "Tower overlap",
        nextStepHint: "Two numbers hit the same cell sector within 60 minutes — verify exact tower azimuth.",
      };
    }
    case "CALL_BEFORE_TXN_LINK": {
      const amt = formatInr(m.amount_inr);
      return {
        title: `Call preceded ${amt} transaction`,
        subtitle: f.summary,
        priority: "attention",
        badgeLabel: "Call → payment",
        nextStepHint: "Inspect the call duration and recipient alongside the bank debit row.",
      };
    }
    case "POSSIBLE_AMOUNT_MATCH": {
      const amt = formatInr(m.amount_inr);
      return {
        title: `Possible amount match (${amt}) without exact UTR`,
        subtitle: f.summary,
        priority: "info",
        badgeLabel: "Possible match",
        nextStepHint: "Fuzzy date/amount link (uncertain) — confirm the official UTR/RRN from the bank statement.",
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
    case "IPDR_CSV":
      return "Internet protocol log (IPDR)";
    case "SDR_CSV":
      return "Subscriber record (SDR/CAF)";
    case "TOWER_DUMP_CSV":
      return "Cell tower dump";
    case "NCRP_CSV":
      return "NCRP / 1930 cybercrime ledger";
    case "EMAIL_EML":
      return "Email evidence (.eml)";
    case "STRUCTURED_LOG":
      return "Structured chat / SMS / JSON log";
    case "DOCX_DOC":
      return "Word document (.docx)";
    case "ARCHIVE_ZIP":
      return "Evidence bundle (.zip)";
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
