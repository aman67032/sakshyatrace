import type { Finding } from "@/lib/types";

export interface OtherSidePanel {
  alternative_explanations: string[];
  evidence_against_alert: string;
  lawful_next_step: string;
}

export interface CourtModelCard {
  method: string;
  model_version: string;
  training_data: string;
  measured_error_note: string;
  compression_robustness: string;
  reproduce_cmd: string;
}

export function getOtherSideForFinding(f: Finding): OtherSidePanel {
  switch (f.category) {
    case "CONTRADICTION":
      return {
        alternative_explanations: [
          "Partial payment, bank fee deduction, or split UPI transfer under a separate UTR.",
          "OCR misread on a low-DPI or cropped payment screenshot (e.g., ₹4,500 read as ₹45,000).",
          "Chat or complaint refers to a different transaction date or superseded draft receipt.",
        ],
        evidence_against_alert:
          "Certified bank-issued PDF statement or NPCI transaction log matching the claimed amount.",
        lawful_next_step: "Request certified bank ledger & UPI switch log under BNSS s. 94 from the nodal officer.",
      };
    case "ENF_SPLICE_DETECTED":
      return {
        alternative_explanations: [
          "Recorder pause/resume, network jitter, or WhatsApp/VoIP codec packet loss.",
          "Strong nearby appliance/motor switching causing transient mains-harmonic shift.",
        ],
        evidence_against_alert:
          "Original unedited recorder file with continuous AAC/WAV frame counters and matching raw call duration.",
        lawful_next_step:
          "Preserve primary recording device where lawful (BNSS s. 94/106) and corroborate with FSL audio examination.",
      };
    case "EVIDENCE_FIREWALL_ALERT":
      return {
        alternative_explanations: [
          "Legitimate PDF scanner app baking an invisible OCR layer underneath the scanned image.",
          "Benign Unicode formatting markers pasted from mixed-language keyboards.",
        ],
        evidence_against_alert:
          "Rendered visual page matches extracted text layer word-for-word with zero steering language.",
        lawful_next_step:
          "Quarantine file as untrusted input; verify original sender-exported file hash and visual render side-by-side.",
      };
    case "MISSING_EXPECTED_EVIDENCE":
      return {
        alternative_explanations: [
          "Voice call occurred over WhatsApp/Telegram VoIP or Wi-Fi calling, absent from GSM CDRs.",
          "Transaction settled after the supplied bank statement's cutoff timestamp.",
        ],
        evidence_against_alert:
          "Extended CDR/IPDR or full-month bank statement covering ±48 hours around the claimed event.",
        lawful_next_step: String(
          f.metadata?.lawful_request ?? "Issue BNSS s. 94 request to TSP/Bank for the missing coverage window."
        ),
      };
    case "MONEY_TRAIL_HOLD":
      return {
        alternative_explanations: [
          "Recipient may be an unwitting merchant, P2P crypto buyer, or family account receiving commingled funds.",
          "Pre-existing clean balance may exceed the disputed inflow under LIBR.",
        ],
        evidence_against_alert: "Valid invoice/KYC history showing lawful consideration for the incoming transfer.",
        lawful_next_step:
          "Seek a proportional lien on the disputed amount only (avoid blanket freeze) pending bank KYC reply.",
      };
    default:
      return {
        alternative_explanations: [
          "Benign operational context, device clock skew, or messaging-app re-encoding.",
        ],
        evidence_against_alert:
          "Corroborating primary record from an independent custodian (bank, TSP, or original handset).",
        lawful_next_step: "Document human review rationale before elevating lead to a draft BSA Sec. 63(4) worksheet.",
      };
  }
}

export function getModelCardForFinding(f: Finding): CourtModelCard {
  switch (f.category) {
    case "CONTRADICTION":
    case "UNVERIFIED_UTR":
    case "INVOICE_MATH_MISMATCH":
    case "MONEY_TRAIL_HOLD":
      return {
        method: "Deterministic ledger/arithmetic verifier (FIFO, Pro-Rata, LIBR & exact UTR match)",
        model_version: "sakshyatrace-deterministic-v2.0",
        training_data: "None (rule-based exact math)",
        measured_error_note:
          "Zero stochastic error on structured CSV inputs; upstream OCR retains reading-error risk.",
        compression_robustness: "N/A for CSV; OCR accuracy drops below 150 DPI or heavy JPEG compression.",
        reproduce_cmd: "python -m pytest prototype/tests/test_money_tracer.py -q",
      };
    case "ENF_SPLICE_DETECTED":
    case "ENF_TIMESTAMP_RECOVERED":
      return {
        method: "STFT/Goertzel 50/100/150 Hz ENF trace + phase-continuity discontinuity detector",
        model_version: "sakshyatrace-enf-v1.2",
        training_data: "ENF-WHU-Dataset (MIT) + synthetic 120s validation corpus (n=10/cell)",
        measured_error_note:
          "0% FP on tested genuine controls; 40–80% recall on 25s synthetic deletions; indicator only.",
        compression_robustness:
          "Degrades sharply under heavy VoIP/WhatsApp speech codecs and low-hum (<10 dB SNR) audio.",
        reproduce_cmd: "python prototype/validate_enf.py --n 10",
      };
    case "EVIDENCE_FIREWALL_ALERT":
      return {
        method: "PyMuPDF visual-vs-stream span inspection + Unicode confusable & prompt-injection scanner",
        model_version: "sakshyatrace-firewall-v1.0",
        training_data: "None (deterministic rule & Unicode-script inspection)",
        measured_error_note: "Deterministic on hidden spans/bidi/script mixes; review scanner-generated OCR layers.",
        compression_robustness: "Applies to PDF streams & text layers; rasterized images need visual OCR comparison.",
        reproduce_cmd: "python -m pytest prototype/tests/test_firewall.py -q",
      };
    case "AI_SEMANTIC_LEAD":
    case "CODED_SLANG_CLAIM":
      return {
        method: "TF-IDF (word 1–2 + char_wb 3–5) + LogisticRegression Hinglish intent classifier (offline JSON)",
        model_version: "hinglish-semantic-v1.0",
        training_data: "Curated synthetic Hinglish corpus (84 samples; v2 target 1,000+)",
        measured_error_note: "Baseline 5-fold CV macro-F1 0.6555; benign FP rate 0.35 — UNCERTAIN lead only.",
        compression_robustness: "Text-only; Devanagari/OCR errors propagate into classification.",
        reproduce_cmd: "python prototype/train_hinglish_intent.py",
      };
    default:
      return {
        method: "Rule-based provenance/metadata forensic check",
        model_version: "sakshyatrace-core-v2.0",
        training_data: "None (deterministic parser)",
        measured_error_note:
          "Container metadata can be stripped or spoofed; absence of metadata is never proof of authenticity.",
        compression_robustness: "Metadata stripped by WhatsApp/Telegram re-encoding.",
        reproduce_cmd: "python -m pytest prototype/tests/test_engine.py -q",
      };
  }
}
