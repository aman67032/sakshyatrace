export interface EvidenceFile {
  file_id: string;
  original_name: string;
  vault_copy_path: string;
  sha256_hash: string;
  source_type:
    | "BANK_CSV"
    | "CDR_CSV"
    | "WHATSAPP_TXT"
    | "PDF_DOC"
    | "IMAGE"
    | "AUDIO_WAV"
    | "VIDEO_MP4"
    | "GRID_LOG"
    | "IPDR_CSV"
    | "SDR_CSV"
    | "TOWER_DUMP_CSV"
    | "NCRP_CSV"
    | "EMAIL_EML"
    | "STRUCTURED_LOG"
    | "DOCX_DOC"
    | "ARCHIVE_ZIP";
}

export interface EvidencePointer {
  file_id: string;
  original_name: string;
  sha256: string;
  locator: string;
  raw_excerpt: string;
}

export interface ReviewDecision {
  decision_id: string;
  finding_id: string;
  reviewer_id: string;
  action:
    | "CONFIRMED"
    | "EDITED"
    | "REJECTED_FALSE_ALARM"
    | "DISMISSED_BENIGN"
    | "MARKED_INCONCLUSIVE";
  note: string;
  decided_at_utc: string;
  prev_hash: string;
  entry_hash: string;
}

export interface Finding {
  finding_id: string;
  category:
    | "CONTRADICTION"
    | "METADATA_TAMPER"
    | "TIMELINE_GAP"
    | "AMBIGUOUS_TZ"
    | "ENF_TIMESTAMP_RECOVERED"
    | "ENF_SPLICE_DETECTED"
    | "BENIGN_REENCODE_WARNING"
    | "ENF_LOW_SNR_INCONCLUSIVE"
    | "CODED_SLANG_CLAIM"
    | "VIDEO_GRID_PRIVACY_AUDIT"
    | "UNVERIFIED_UTR"
    | "INVOICE_MATH_MISMATCH"
    | "PIXEL_FORENSIC_ANOMALY"
    | "AI_PROVENANCE_INDICATOR"
    | "AI_SEMANTIC_LEAD"
    | "EVIDENCE_FIREWALL_ALERT"
    | "MONEY_TRAIL_HOLD"
    | "MISSING_EXPECTED_EVIDENCE"
    | "PLAYBOOK_STAGE_SIGNAL"
    | "SHARED_CONTACT_LINK"
    | "SHARED_IMEI_LINK"
    | "CO_LOCATED_TOWER_LINK"
    | "CALL_BEFORE_TXN_LINK"
    | "POSSIBLE_AMOUNT_MATCH";
  is_alert: boolean;
  confidence: "HIGH" | "MEDIUM" | "UNCERTAIN" | "INCONCLUSIVE";
  uncertainty_reason?: string | null;
  summary: string;
  evidence_pointers: EvidencePointer[];
  metadata: Record<string, unknown>;
  review_decision?: ReviewDecision | null;
}

export interface TimelineEvent {
  event_id: string;
  file_id: string;
  source_type: string;
  source_locator: string;
  raw_excerpt: string;
  ts_raw: string;
  ts_utc: string | null;
  tz_confidence: "EXACT" | "IST_ASSUMED" | "AMBIGUOUS" | "ENF_VERIFIED";
  actor_from?: string | null;
  actor_to?: string | null;
  amount_inr?: number | null;
  utr_ref?: string | null;
  event_type: string;
}

export interface EnfPlotData {
  times_sec: number[];
  extracted_freqs_hz: number[];
  pre_ref_freqs_hz: number[];
  post_ref_freqs_hz: number[];
  correlation_r: number | null;
  matched_start_iso: string | null;
  harmonic_used_hz: number | null;
  call_snr_db: number | null;
  h0_snr_db: number | null;
  splice_sec: number | null;
  source_dataset: string;
}

export interface CaseMetrics {
  files_count: number;
  events_count: number;
  findings_count: number;
  alerts_count: number;
  controls_count: number;
  source_linkage_pct: number;
  reviewed_count: number;
}

export interface CasePayload {
  case_id: string;
  evidence_files: EvidenceFile[];
  events: TimelineEvent[];
  findings: Finding[];
  reviews: ReviewDecision[];
  audit_chain_valid: boolean;
  enf_plot: EnfPlotData | null;
  metrics: CaseMetrics;
}
