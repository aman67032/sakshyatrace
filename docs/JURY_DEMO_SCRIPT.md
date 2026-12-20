# SakshyaTrace — Jury Demo Script & Reproducibility Card

## 1. Main Demo: Investigator Workbench (`/workbench`) — ~2.5 min
**Story:** End-to-end deterministic triage from preserved multi-source evidence to human-verified, hash-chained audit export.

1. **Multi-source intake (`CASE-SYN-001`):** Show the 8 preserved evidence files (bank CSV, telecom CDR, WhatsApp `.txt`, Canva-edited PDF, 50 Hz audio + real `ENF-WHU-Dataset` reference/control files). Note that originals are read-only and SHA-256 hashed at intake.
2. **Source-linked findings:** Click a finding (e.g., UTR ₹45,000 vs ₹4,500 contradiction or Canva PDF edit) and open the linked source pointer (`line:9`, `pdf:metadata+font_dictionary`, `audio:sec_91`) to inspect the original excerpt.
3. **Human-in-the-loop verification:** Confirm or dismiss a finding; highlight that coded slang (`"2 peti"`) is surfaced as **`UNCERTAIN`** rather than auto-booked into the ledger. Show the SHA-256 hash-chained decision log (`GENESIS_00000000 → entry_hash`).
4. **Export & BSA Sec. 63(4) worksheet:** Export the audit bundle and open the BSA Sec. 63(4) modal — point out the red **`UNSIGNED DRAFT`** banner, missing-field completeness check, custody log, and Part A / Part B signature requirement.

---

## 2. Secondary Demo: Citizen 1930 & Video Check (`/verify`) — ~45 sec
**Story:** A separate, privacy-oriented pre-triage surface for citizens before calling Helpline 1930 — **not** the police workbench.

1. Click **"Try sample scam"** to run local browser triage (flags Canva edit, UTR mismatch, `"2 peti"` slang, and 50 Hz ENF jump at ~1m 31s).
2. If showing video, highlight 0.5x slow-mo, 50/100 Hz ENF indicator, and the **AI Side-Channel Privacy Checklist** (UPI PIN hand patterns, lip-reading, pen motion, reflections, IDs/QR, keystroke audio) as a manual redaction guide with **0 bytes sent to cloud AI**.

---

## 3. Exact Forensic & Legal Guardrails (Say This Clearly)
- **ENF splice detection:** A **forensic indicator** (candidate cut/pause/codec drop) for human review — **never** definitive proof of tampering. `CONSISTENT` means "no discontinuity found", not "authentic".
- **GPS & encoder metadata:** Container-level investigative leads only — cannot independently prove video authenticity.
- **Privacy claim:** Static import-graph audit (`scripts/privacy_audit.mjs`) passed, and a live Chrome DevTools capture of the `"Try sample scam"` session on `https://sakshyatrace.vercel.app/verify` recorded **20 same-origin `GET`s, `0` `POST`s, and `0` third-party calls**. That describes the tested session, not every possible browser extension or interaction.
- **BSA 2023 Sec. 63(4) output:** Explicitly an **unsigned draft / worksheet** requiring custodian (Part A) and expert (Part B) completion and physical/DSC signatures; court admissibility is decided by the court.

---

## 4. Reproducibility & Provenance (Jury Q&A Cheat-Sheet)

| Check | Command | Observed Result | Artifact |
|---|---|---|---|
| **Unit & API tests** | `python -m pytest prototype/tests/test_engine.py backend/test_api.py -v` | `12 passed` (includes WA re-encode & `H0` no-ENF false-positive controls) | `prototype/tests/test_engine.py`, `backend/test_api.py` |
| **ENF synthetic validation** | `python prototype/validate_enf.py --n 10` | **Synthetic** 120s clips (`n=10/cell`): 0% FP on genuine, 100% `UNCERTAIN` on no-hum, 90–100% foreign insert, **40–80% on 25s deletions** (does not replace a real lab corpus) | `prototype/results/enf_validation_report.json` |
| **Scalability benchmark** | `python prototype/scale_benchmark.py` | 200 files: `3.4 s` / `31 MB` heap; 30 min @ 8 kHz audio: `3.9 s` / `247 MB` heap (22-core Windows 11, Python 3.13.3) | `prototype/results/scalability_report.json` |
| **Static privacy audit** | `node scripts/privacy_audit.mjs` | `PASS: true` (6 files in `/verify` graph, 0 analytics deps, CSP enforced) | `docs/privacy_audit_static.json` |
| **Frontend build** | `cd frontend; npm run build` | Exited `0` | — |

**Data Provenance:** Real audio controls and grid reference come from `ENF-WHU-Dataset` (`real_whu_spliced_call.wav`, `real_whu_h0_no_enf.wav`, `real_grid_ref_whu.csv`); synthetic scam artifacts (`bank_statement.csv`, `telecom_cdr.csv`, `whatsapp_chat.txt`, `receipt_forged_45k.pdf`, `IMG-20261014-WA0004.jpg`) are generated deterministically by `prototype/generate_synthetic_case.py`. Full limits: [EVIDENCE_AND_LIMITS.md](EVIDENCE_AND_LIMITS.md).
