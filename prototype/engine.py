"""SakshyaTrace offline forensic timeline, tamper triage, and 50 Hz ENF verification engine."""

from __future__ import annotations

import csv
import hashlib
import json
import re
import shutil
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple

import fitz  # PyMuPDF
from PIL import Image
from pydantic import BaseModel, Field, field_validator

from claim_ledger import build_model_card, build_other_side
from enf import assess_enf, detect_enf_splices, extract_enf_trace, grid_match_significance, match_enf_to_grid
from firewall import inspect_pdf_firewall, scan_text_for_attacks
from jpeg_forensics import analyze_jpeg_forensics
from mp4_forensics import inspect_mp4_forensics

IST = timezone(timedelta(hours=5, minutes=30))

UTR_RE = re.compile(r"\b(UTR[A-Z0-9]{6,16})\b", re.IGNORECASE)
INR_RE = re.compile(
    r"(?:₹|INR|Rs\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)\s*(k|hazar|hazaar|lakh|lac|crore|cr)?\b",
    re.IGNORECASE,
)
SHORTHAND_INR_RE = re.compile(
    r"\b([0-9]+(?:\.[0-9]+)?)\s*(hazar|hazaar|lakh|lac|crore|cr)\b",
    re.IGNORECASE,
)
SLANG_MULTIPLIERS: Dict[str, float] = {"peti": 100_000.0, "khoka": 10_000_000.0}
SLANG_RE = re.compile(r"\b([0-9]+(?:\.[0-9]+)?)\s*(peti|khoka)\b", re.IGNORECASE)
ISO6709_RE = re.compile(rb"([+-]\d{2,3}\.\d{3,8})([+-]\d{2,3}\.\d{3,8})")
WA_LINE_RE = re.compile(
    r"^\[?(\d{1,2}/\d{1,2}/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)\]?\s*(?:-\s*)?([^:]+):\s+(.*)$",
    re.IGNORECASE,
)


class EvidenceFile(BaseModel):
    file_id: str
    original_name: str
    vault_copy_path: str
    sha256_hash: str
    source_type: Literal[
        "BANK_CSV",
        "CDR_CSV",
        "WHATSAPP_TXT",
        "PDF_DOC",
        "IMAGE",
        "AUDIO_WAV",
        "VIDEO_MP4",
        "GRID_LOG",
    ]


class EvidencePointer(BaseModel):
    file_id: str
    original_name: str
    sha256: str
    locator: str
    raw_excerpt: str

    @field_validator("sha256", "locator", "raw_excerpt")
    @classmethod
    def non_empty_field(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Provenance pointer fields must be non-empty")
        return v


class TimelineEvent(BaseModel):
    event_id: str
    file_id: str
    source_type: str
    source_locator: str
    raw_excerpt: str
    ts_raw: str
    ts_utc: Optional[str]
    tz_confidence: Literal["EXACT", "IST_ASSUMED", "AMBIGUOUS", "ENF_VERIFIED"]
    actor_from: Optional[str] = None
    actor_to: Optional[str] = None
    amount_inr: Optional[float] = None
    utr_ref: Optional[str] = None
    event_type: str


class Finding(BaseModel):
    finding_id: str
    category: Literal[
        "CONTRADICTION",
        "METADATA_TAMPER",
        "TIMELINE_GAP",
        "AMBIGUOUS_TZ",
        "ENF_TIMESTAMP_RECOVERED",
        "ENF_SPLICE_DETECTED",
        "BENIGN_REENCODE_WARNING",
        "ENF_LOW_SNR_INCONCLUSIVE",
        "CODED_SLANG_CLAIM",
        "VIDEO_GRID_PRIVACY_AUDIT",
        "UNVERIFIED_UTR",
        "INVOICE_MATH_MISMATCH",
        "PIXEL_FORENSIC_ANOMALY",
        "AI_SEMANTIC_LEAD",
        "EVIDENCE_FIREWALL_ALERT",
        "MONEY_TRAIL_HOLD",
        "MISSING_EXPECTED_EVIDENCE",
        "PLAYBOOK_STAGE_SIGNAL",
    ]
    is_alert: bool
    confidence: Literal["HIGH", "MEDIUM", "UNCERTAIN", "INCONCLUSIVE"]
    uncertainty_reason: Optional[str] = None
    summary: str
    evidence_pointers: List[EvidencePointer] = Field(..., min_length=1)
    metadata: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("evidence_pointers")
    @classmethod
    def require_pointers(cls, v: List[EvidencePointer]) -> List[EvidencePointer]:
        if not v:
            raise ValueError("Zero-hallucination invariant violated: finding requires >= 1 EvidencePointer")
        return v


class ReviewDecision(BaseModel):
    decision_id: str
    finding_id: str
    reviewer_id: str
    action: Literal["CONFIRMED", "EDITED", "REJECTED_FALSE_ALARM", "DISMISSED_BENIGN", "MARKED_INCONCLUSIVE"]
    note: str
    decided_at_utc: str
    prev_hash: str
    entry_hash: str


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _init_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS evidence_files (
            file_id TEXT PRIMARY KEY,
            original_name TEXT NOT NULL,
            vault_copy_path TEXT NOT NULL,
            sha256_hash TEXT NOT NULL,
            source_type TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS timeline_events (
            event_id TEXT PRIMARY KEY,
            file_id TEXT NOT NULL,
            source_type TEXT NOT NULL,
            source_locator TEXT NOT NULL,
            raw_excerpt TEXT NOT NULL,
            ts_raw TEXT NOT NULL,
            ts_utc TEXT,
            tz_confidence TEXT NOT NULL,
            actor_from TEXT,
            actor_to TEXT,
            amount_inr REAL,
            utr_ref TEXT,
            event_type TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS findings (
            finding_id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            is_alert INTEGER NOT NULL,
            confidence TEXT NOT NULL,
            uncertainty_reason TEXT,
            summary TEXT NOT NULL,
            pointers_json TEXT NOT NULL,
            metadata_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS review_decisions (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            decision_id TEXT NOT NULL UNIQUE,
            finding_id TEXT NOT NULL,
            reviewer_id TEXT NOT NULL,
            action TEXT NOT NULL,
            note TEXT NOT NULL,
            decided_at_utc TEXT NOT NULL,
            prev_hash TEXT NOT NULL,
            entry_hash TEXT NOT NULL
        );
        """
    )
    conn.commit()
    return conn


def _classify_source(path: Path) -> Optional[str]:
    name = path.name.lower()
    ext = path.suffix.lower()
    if name == "bank_statement.csv":
        return "BANK_CSV"
    if name == "telecom_cdr.csv":
        return "CDR_CSV"
    if name == "whatsapp_chat.txt":
        return "WHATSAPP_TXT"
    if name == "grid_frequency_log.csv" or ("grid" in name and ext == ".csv"):
        return "GRID_LOG"
    if ext == ".csv":
        try:
            head = path.read_text(encoding="utf-8", errors="ignore")[:2048].lower()
        except OSError:
            return None
        first_line = head.splitlines()[0] if head.splitlines() else ""
        if "grid_freq" in first_line:
            return "GRID_LOG"
        if any(k in first_line for k in ("calling_party", "called_party", "call_timestamp", "duration_sec")):
            return "CDR_CSV"
        if any(k in first_line for k in ("utr", "amount", "txn", "debit", "credit", "counterparty", "balance")):
            return "BANK_CSV"
        return None
    if ext == ".txt":
        try:
            sample = path.read_text(encoding="utf-8", errors="ignore")[:4096]
        except OSError:
            return None
        if any(WA_LINE_RE.match(ln.strip()) for ln in sample.splitlines() if ln.strip()):
            return "WHATSAPP_TXT"
        return None
    if ext == ".pdf":
        return "PDF_DOC"
    if ext in {".jpg", ".jpeg", ".png"}:
        return "IMAGE"
    if ext == ".wav":
        return "AUDIO_WAV"
    if ext in {".mp4", ".mov", ".webm"}:
        return "VIDEO_MP4"
    return None


def _parse_pdf_date_delta_hours(creation: str, mod: str) -> Optional[float]:
    def _parse(s: str) -> Optional[datetime]:
        m = re.match(r"D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})", s or "")
        if not m:
            return None
        return datetime(*map(int, m.groups()), tzinfo=timezone.utc)

    d1, d2 = _parse(creation), _parse(mod)
    if d1 and d2:
        return round((d2 - d1).total_seconds() / 3600.0, 2)
    return None


_UNIT_SCALE = {
    "k": 1_000.0,
    "hazar": 1_000.0,
    "hazaar": 1_000.0,
    "lakh": 100_000.0,
    "lac": 100_000.0,
    "crore": 10_000_000.0,
    "cr": 10_000_000.0,
}


def _extract_inr(text: str) -> Optional[float]:
    m = INR_RE.search(text)
    if m:
        base = float(m.group(1).replace(",", ""))
        unit = (m.group(2) or "").lower()
        return base * _UNIT_SCALE.get(unit, 1.0)
    m2 = SHORTHAND_INR_RE.search(text)
    if m2:
        return float(m2.group(1)) * _UNIT_SCALE[m2.group(2).lower()]
    return None


def _extract_coded_slang(text: str) -> Optional[Tuple[str, float]]:
    m = SLANG_RE.search(text)
    if not m:
        return None
    qty = float(m.group(1))
    unit = m.group(2).lower()
    return f"{m.group(1)} {unit}", qty * SLANG_MULTIPLIERS[unit]


def _parse_wa_datetime(date_s: str, time_s: str) -> Optional[datetime]:
    clean_t = re.sub(r"\.", "", time_s.strip()).upper()
    for d_fmt in ("%d/%m/%Y", "%d/%m/%y", "%m/%d/%Y", "%m/%d/%y"):
        for t_fmt in ("%I:%M %p", "%I:%M:%S %p", "%H:%M", "%H:%M:%S"):
            try:
                return datetime.strptime(f"{date_s.strip()} {clean_t}", f"{d_fmt} {t_fmt}").replace(tzinfo=IST)
            except ValueError:
                continue
    return None


def _inspect_video_container(path: Path) -> Dict[str, Any]:
    return inspect_mp4_forensics(path.read_bytes(), path.name)


def _extract_utr(text: str) -> Optional[str]:
    m = UTR_RE.search(text)
    return m.group(1).upper() if m else None


def run_case_analysis(
    case_id: str,
    input_dir: Path,
    vault_root: Path,
    db_path: Path,
    *,
    preserve_reviews: bool = False,
) -> Dict[str, Any]:
    """Execute full 4-stage SakshyaTrace pipeline on a case directory."""
    if db_path.exists() and not preserve_reviews:
        db_path.unlink()
    case_vault = vault_root / case_id
    if case_vault.exists():
        shutil.rmtree(case_vault)
    case_vault.mkdir(parents=True, exist_ok=True)

    conn = _init_db(db_path)
    if preserve_reviews:
        conn.execute("DELETE FROM evidence_files")
        conn.execute("DELETE FROM timeline_events")
        conn.execute("DELETE FROM findings")
        conn.commit()
    try:
        # Stage 1: Immutable Forensic Intake
        evidence_map: Dict[str, EvidenceFile] = {}
        file_idx = 0
        for p in sorted(input_dir.iterdir()):
            if not p.is_file():
                continue
            src_type = _classify_source(p)
            if not src_type:
                continue
            file_idx += 1
            file_id = f"F{file_idx:03d}"
            digest = sha256_file(p)
            vault_copy = case_vault / p.name
            shutil.copy2(p, vault_copy)
            # Verify copy integrity immediately
            if sha256_file(vault_copy) != digest:
                raise RuntimeError(f"Vault copy hash mismatch for {p.name}")

            ef = EvidenceFile(
                file_id=file_id,
                original_name=p.name,
                vault_copy_path=str(vault_copy),
                sha256_hash=digest,
                source_type=src_type,  # type: ignore[arg-type]
            )
            evidence_map[p.name] = ef
            conn.execute(
                "INSERT INTO evidence_files VALUES (?, ?, ?, ?, ?)",
                (ef.file_id, ef.original_name, ef.vault_copy_path, ef.sha256_hash, ef.source_type),
            )

        events: List[TimelineEvent] = []
        findings: List[Finding] = []
        bank_by_utr: Dict[str, Tuple[float, TimelineEvent, EvidenceFile]] = {}
        whatsapp_times_utc: List[Tuple[datetime, int, str, EvidenceFile]] = []
        grid_timestamps: List[str] = []
        grid_freqs: List[float] = []
        enf_details: Dict[str, Any] = {}

        # Load grid reference log if present
        grid_efs = [ef for ef in evidence_map.values() if ef.source_type == "GRID_LOG"]
        if grid_efs:
            ef_grid = grid_efs[0]
            with Path(ef_grid.vault_copy_path).open("r", encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    grid_timestamps.append(row["timestamp_ist"])
                    grid_freqs.append(float(row["grid_freq_hz"]))

        # Stage 2A: Bank CSV (supports any filename classified as BANK_CSV)
        bank_efs = [ef for ef in evidence_map.values() if ef.source_type == "BANK_CSV"]
        for b_idx, ef in enumerate(bank_efs):
            id_prefix = "EV-BANK" if b_idx == 0 and ef.original_name == "bank_statement.csv" else f"EV-BANK-{ef.file_id}"
            with Path(ef.vault_copy_path).open("r", encoding="utf-8", errors="ignore") as f:
                for row_num, row in enumerate(csv.DictReader(f), start=2):
                    norm = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
                    ts_val = norm.get("timestamp_utc") or norm.get("timestamp") or norm.get("date") or ""
                    amt_val = norm.get("amount_inr") or norm.get("amount") or norm.get("debit") or norm.get("credit") or ""
                    utr_val = norm.get("utr_ref") or norm.get("utr") or norm.get("reference") or ""
                    txn_type = norm.get("txn_type") or norm.get("type") or "TXN"
                    cparty = norm.get("counterparty") or norm.get("payee") or norm.get("narration") or "UNKNOWN"
                    if not amt_val:
                        continue
                    try:
                        amt = float(amt_val.replace(",", ""))
                    except ValueError:
                        continue
                    try:
                        ts_utc = datetime.fromisoformat(ts_val.replace("Z", "+00:00")) if ts_val else None
                    except ValueError:
                        ts_utc = None
                    utr = utr_val.upper() if utr_val else _extract_utr(" ".join(norm.values())) or ""
                    excerpt = f"{ts_val} | {utr or 'NO_UTR'} | {txn_type} | INR {amt:.2f} | {cparty}"
                    ev = TimelineEvent(
                        event_id=f"{id_prefix}-{row_num}",
                        file_id=ef.file_id,
                        source_type=ef.source_type,
                        source_locator=f"row:{row_num}",
                        raw_excerpt=excerpt,
                        ts_raw=ts_val or f"row:{row_num}",
                        ts_utc=ts_utc.isoformat() if ts_utc else None,
                        tz_confidence="EXACT" if ts_utc else "AMBIGUOUS",
                        actor_to=cparty,
                        amount_inr=amt,
                        utr_ref=utr or None,
                        event_type=f"BANK_{txn_type}",
                    )
                    events.append(ev)
                    if utr:
                        bank_by_utr[utr] = (amt, ev, ef)

        # Stage 2B: Telecom CDR CSV (supports any filename classified as CDR_CSV)
        cdr_events: List[Tuple[TimelineEvent, EvidenceFile]] = []
        cdr_efs = [ef for ef in evidence_map.values() if ef.source_type == "CDR_CSV"]
        for c_idx, ef in enumerate(cdr_efs):
            ev_prefix = "EV-CDR" if c_idx == 0 and ef.original_name == "telecom_cdr.csv" else f"EV-CDR-{ef.file_id}"
            fnd_prefix = "FND-TZ" if c_idx == 0 and ef.original_name == "telecom_cdr.csv" else f"FND-TZ-{ef.file_id}"
            with Path(ef.vault_copy_path).open("r", encoding="utf-8", errors="ignore") as f:
                for row_num, row in enumerate(csv.DictReader(f), start=2):
                    tz_str = (row.get("timezone") or "").strip()
                    ts_raw = (row.get("call_timestamp") or "").strip()
                    if not ts_raw:
                        continue
                    calling = row.get("calling_party") or "UNKNOWN"
                    called = row.get("called_party") or "UNKNOWN"
                    dur = row.get("duration_sec") or "0"
                    ctype = row.get("call_type") or "VOICE"
                    excerpt = f"{ts_raw} (tz='{tz_str}') | {calling} -> {called} | {dur}s"
                    if not tz_str:
                        ev = TimelineEvent(
                            event_id=f"{ev_prefix}-{row_num}",
                            file_id=ef.file_id,
                            source_type=ef.source_type,
                            source_locator=f"row:{row_num}",
                            raw_excerpt=excerpt,
                            ts_raw=ts_raw,
                            ts_utc=None,
                            tz_confidence="AMBIGUOUS",
                            actor_from=calling,
                            actor_to=called,
                            event_type=ctype,
                        )
                        events.append(ev)
                        naive_dt = datetime.fromisoformat(ts_raw)
                        cand_if_utc = naive_dt.replace(tzinfo=timezone.utc).astimezone(IST).isoformat()
                        cand_if_ist = naive_dt.replace(tzinfo=IST).isoformat()
                        findings.append(
                            Finding(
                                finding_id=f"{fnd_prefix}-{row_num}",
                                category="AMBIGUOUS_TZ",
                                is_alert=True,
                                confidence="UNCERTAIN",
                                uncertainty_reason="Missing timezone header in CDR export; timestamp cannot be uniquely placed without IO confirmation.",
                                summary=(
                                    f"CDR row {row_num} ({ts_raw}) lacks timezone metadata. "
                                    f"Candidate IST times: {cand_if_utc} (if source was UTC) or {cand_if_ist} (if source was IST)."
                                ),
                                evidence_pointers=[
                                    EvidencePointer(
                                        file_id=ef.file_id,
                                        original_name=ef.original_name,
                                        sha256=ef.sha256_hash,
                                        locator=f"row:{row_num}",
                                        raw_excerpt=excerpt,
                                    )
                                ],
                                metadata={"candidate_if_utc_to_ist": cand_if_utc, "candidate_if_ist": cand_if_ist},
                            )
                        )
                    else:
                        dt = datetime.fromisoformat(f"{ts_raw}{tz_str}")
                        ev = TimelineEvent(
                            event_id=f"{ev_prefix}-{row_num}",
                            file_id=ef.file_id,
                            source_type=ef.source_type,
                            source_locator=f"row:{row_num}",
                            raw_excerpt=excerpt,
                            ts_raw=f"{ts_raw}{tz_str}",
                            ts_utc=dt.astimezone(timezone.utc).isoformat(),
                            tz_confidence="EXACT",
                            actor_from=calling,
                            actor_to=called,
                            event_type=ctype,
                        )
                        events.append(ev)
                        cdr_events.append((ev, ef))

        # Stage 2C: Hinglish WhatsApp TXT (any WHATSAPP_TXT export + coded slang UNCERTAIN guardrail)
        wa_efs = [ef for ef in evidence_map.values() if ef.source_type == "WHATSAPP_TXT"]
        for w_idx, ef in enumerate(wa_efs):
            wa_prefix = "EV-WA" if w_idx == 0 and ef.original_name == "whatsapp_chat.txt" else f"EV-WA-{ef.file_id}"
            lines = Path(ef.vault_copy_path).read_text(encoding="utf-8", errors="ignore").splitlines()
            for fw_idx, fw in enumerate(scan_text_for_attacks("\n".join(lines), source_locator="whatsapp:text"), start=1):
                findings.append(
                    Finding(
                        finding_id=f"FND-FW-{ef.file_id}-{fw_idx}",
                        category="EVIDENCE_FIREWALL_ALERT",
                        is_alert=True,
                        confidence="HIGH",
                        summary=f"{fw['attack_type']} in {ef.original_name}: {fw['explanation']}",
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator=str(fw.get("locator", "whatsapp:text")),
                                raw_excerpt=str(fw.get("raw_excerpt", fw["attack_type"])),
                            )
                        ],
                        metadata={"attack_type": fw["attack_type"], "severity": fw.get("severity", "HIGH")},
                    )
                )
            for line_num, raw_line in enumerate(lines, start=1):
                m = WA_LINE_RE.match(raw_line.strip())
                if not m:
                    continue
                date_s, time_s, sender, body = m.groups()
                dt_ist = _parse_wa_datetime(date_s, time_s)
                if not dt_ist:
                    continue
                dt_utc = dt_ist.astimezone(timezone.utc)
                utr = _extract_utr(body)
                amt = _extract_inr(body)
                slang = _extract_coded_slang(body)
                ev = TimelineEvent(
                    event_id=f"{wa_prefix}-{line_num}",
                    file_id=ef.file_id,
                    source_type=ef.source_type,
                    source_locator=f"line:{line_num}",
                    raw_excerpt=raw_line.strip(),
                    ts_raw=f"{date_s} {time_s} IST",
                    ts_utc=dt_utc.isoformat(),
                    tz_confidence="IST_ASSUMED",
                    actor_from=sender.strip(),
                    amount_inr=amt,
                    utr_ref=utr,
                    event_type="CHAT_MSG",
                )
                events.append(ev)
                whatsapp_times_utc.append((dt_utc, line_num, raw_line.strip(), ef))

                if slang:
                    slang_phrase, cand_inr = slang
                    findings.append(
                        Finding(
                            finding_id=f"FND-SLANG-{ef.file_id}-{line_num}",
                            category="CODED_SLANG_CLAIM",
                            is_alert=True,
                            confidence="UNCERTAIN",
                            uncertainty_reason=(
                                f"Coded Hinglish money term '{slang_phrase}' requires human dialect confirmation "
                                f"(candidate INR {cand_inr:,.2f} not auto-booked to ledger)."
                            ),
                            summary=(
                                f"Coded Hinglish amount '{slang_phrase}' in {ef.original_name} line {line_num} "
                                f"(candidate INR {cand_inr:,.2f}) flagged for human investigator verification."
                            ),
                            evidence_pointers=[
                                EvidencePointer(
                                    file_id=ef.file_id,
                                    original_name=ef.original_name,
                                    sha256=ef.sha256_hash,
                                    locator=f"line:{line_num}",
                                    raw_excerpt=raw_line.strip(),
                                )
                            ],
                            metadata={"slang_term": slang_phrase, "candidate_inr": cand_inr, "sender": sender.strip()},
                        )
                    )

                # Cross-source UTR amount contradiction check
                if utr and amt is not None and utr in bank_by_utr:
                    bank_amt, bank_ev, bank_ef = bank_by_utr[utr]
                    if abs(bank_amt - amt) > 1.0:
                        contra_id = (
                            f"FND-CONTRA-{utr}"
                            if ef.original_name == "whatsapp_chat.txt"
                            else f"FND-CONTRA-{ef.file_id}-{line_num}-{utr}"
                        )
                        findings.append(
                            Finding(
                                finding_id=contra_id,
                                category="CONTRADICTION",
                                is_alert=True,
                                confidence="HIGH",
                                summary=(
                                    f"Amount contradiction for {utr}: chat line {line_num} claims INR {amt:,.2f}, "
                                    f"while bank ledger {bank_ev.source_locator} records INR {bank_amt:,.2f}."
                                ),
                                evidence_pointers=[
                                    EvidencePointer(
                                        file_id=ef.file_id,
                                        original_name=ef.original_name,
                                        sha256=ef.sha256_hash,
                                        locator=f"line:{line_num}",
                                        raw_excerpt=raw_line.strip(),
                                    ),
                                    EvidencePointer(
                                        file_id=bank_ef.file_id,
                                        original_name=bank_ef.original_name,
                                        sha256=bank_ef.sha256_hash,
                                        locator=bank_ev.source_locator,
                                        raw_excerpt=bank_ev.raw_excerpt,
                                    ),
                                ],
                                metadata={"utr_ref": utr, "claimed_inr": amt, "ledger_inr": bank_amt},
                            )
                        )

        # Stage 2D: Timeline Gap Analysis (WhatsApp silence spanning CDR calls + high-value bank txn)
        whatsapp_times_utc.sort(key=lambda x: x[0])
        for i in range(len(whatsapp_times_utc) - 1):
            t_start, ln_start, txt_start, ef_wa = whatsapp_times_utc[i]
            t_end, ln_end, txt_end, ef_wa_end = whatsapp_times_utc[i + 1]
            if ef_wa.file_id != ef_wa_end.file_id:
                continue
            gap_hours = (t_end - t_start).total_seconds() / 3600.0
            if gap_hours >= 3.0:
                hidden_calls = [
                    (c, c_ef)
                    for c, c_ef in cdr_events
                    if c.ts_utc and t_start < datetime.fromisoformat(c.ts_utc) < t_end
                ]
                hidden_txns = [
                    (ev, b_ef)
                    for _, ev, b_ef in bank_by_utr.values()
                    if ev.ts_utc and t_start < datetime.fromisoformat(ev.ts_utc) < t_end and (ev.amount_inr or 0) >= 10000
                ]
                if hidden_calls or hidden_txns:
                    ptrs = [
                        EvidencePointer(
                            file_id=ef_wa.file_id,
                            original_name=ef_wa.original_name,
                            sha256=ef_wa.sha256_hash,
                            locator=f"line:{ln_start}-{ln_end}",
                            raw_excerpt=f"{txt_start}  [...]  {txt_end}",
                        )
                    ]
                    for c, cdr_ef in hidden_calls[:2]:
                        ptrs.append(
                            EvidencePointer(
                                file_id=cdr_ef.file_id,
                                original_name=cdr_ef.original_name,
                                sha256=cdr_ef.sha256_hash,
                                locator=c.source_locator,
                                raw_excerpt=c.raw_excerpt,
                            )
                        )
                    for tx, b_ef in hidden_txns[:1]:
                        ptrs.append(
                            EvidencePointer(
                                file_id=b_ef.file_id,
                                original_name=b_ef.original_name,
                                sha256=b_ef.sha256_hash,
                                locator=tx.source_locator,
                                raw_excerpt=tx.raw_excerpt,
                            )
                        )
                    gap_id = (
                        f"FND-GAP-{ln_start}-{ln_end}"
                        if ef_wa.original_name == "whatsapp_chat.txt"
                        else f"FND-GAP-{ef_wa.file_id}-{ln_start}-{ln_end}"
                    )
                    findings.append(
                        Finding(
                            finding_id=gap_id,
                            category="TIMELINE_GAP",
                            is_alert=True,
                            confidence="MEDIUM",
                            uncertainty_reason="Chat gap may reflect deleted messages or off-app voice coordination; requires IO review.",
                            summary=(
                                f"{gap_hours:.1f}-hour WhatsApp silence (lines {ln_start}-{ln_end}) spans "
                                f"{len(hidden_calls)} voice CDR calls and {len(hidden_txns)} high-value bank transfer(s)."
                            ),
                            evidence_pointers=ptrs,
                            metadata={"gap_hours": round(gap_hours, 2), "hidden_cdr_count": len(hidden_calls)},
                        )
                    )

        # Stage 2E: PDF Metadata & Font-Layer Forensics
        for ef in evidence_map.values():
            if ef.source_type != "PDF_DOC":
                continue
            doc = fitz.open(ef.vault_copy_path)
            meta = doc.metadata or {}
            producer = meta.get("producer", "") or ""
            c_date = meta.get("creationDate", "") or ""
            m_date = meta.get("modDate", "") or ""
            delta_hrs = _parse_pdf_date_delta_hours(c_date, m_date)

            fonts = set()
            full_text_parts = []
            for page in doc:
                full_text_parts.append(page.get_text("text"))
                for b in page.get_text("dict").get("blocks", []):
                    for l in b.get("lines", []):
                        for s in l.get("spans", []):
                            if s.get("font"):
                                fonts.add(s["font"])
            doc.close()

            full_text = " ".join(full_text_parts)
            pdf_utr = _extract_utr(full_text)
            pdf_amt = _extract_inr(full_text)
            suspicious_prod = any(
                k in producer.lower()
                for k in ("canva", "photoshop", "illustrator", "gimp", "ilovepdf", "sejda", "foxit", "pdf editor")
            )
            has_courier_overlay = any("courier" in f.lower() for f in fonts) and len(fonts) >= 2

            fw_pdf = inspect_pdf_firewall(ef.vault_copy_path)
            for fw_idx, fw in enumerate(fw_pdf.get("alerts", []), start=1):
                findings.append(
                    Finding(
                        finding_id=f"FND-FW-{ef.file_id}-{fw_idx}",
                        category="EVIDENCE_FIREWALL_ALERT",
                        is_alert=True,
                        confidence="HIGH",
                        summary=f"{fw['attack_type']} in {ef.original_name}: {fw['explanation']}",
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator=str(fw.get("locator", "pdf:stream")),
                                raw_excerpt=str(fw.get("raw_excerpt", fw["attack_type"])),
                            )
                        ],
                        metadata={"attack_type": fw["attack_type"], "severity": fw.get("severity", "HIGH")},
                    )
                )

            if suspicious_prod or (delta_hrs is not None and delta_hrs > 1.0) or has_courier_overlay:
                ptrs = [
                    EvidencePointer(
                        file_id=ef.file_id,
                        original_name=ef.original_name,
                        sha256=ef.sha256_hash,
                        locator="page:1,metadata+font_tree",
                        raw_excerpt=f"Producer='{producer}', ModDelta={delta_hrs}h, Fonts={sorted(fonts)}, Claim={pdf_utr}/INR {pdf_amt}",
                    )
                ]
                if pdf_utr and pdf_utr in bank_by_utr:
                    b_amt, b_ev, b_ef = bank_by_utr[pdf_utr]
                    ptrs.append(
                        EvidencePointer(
                            file_id=b_ef.file_id,
                            original_name=b_ef.original_name,
                            sha256=b_ef.sha256_hash,
                            locator=b_ev.source_locator,
                            raw_excerpt=b_ev.raw_excerpt,
                        )
                    )
                findings.append(
                    Finding(
                        finding_id=f"FND-PDF-{ef.file_id}",
                        category="METADATA_TAMPER",
                        is_alert=True,
                        confidence="HIGH",
                        summary=(
                            f"PDF metadata & font-layer tamper signals in {ef.original_name}: "
                            f"Producer='{producer}', ModDate +{delta_hrs}h after CreationDate, mixed fonts {sorted(fonts)}."
                        ),
                        evidence_pointers=ptrs,
                        metadata={"producer": producer, "mod_delta_hours": delta_hrs, "fonts": sorted(fonts)},
                    )
                )
            elif pdf_utr and bank_by_utr:
                if pdf_utr not in bank_by_utr:
                    findings.append(
                        Finding(
                            finding_id=f"FND-UNV-UTR-{ef.file_id}-{pdf_utr}",
                            category="UNVERIFIED_UTR",
                            is_alert=True,
                            confidence="HIGH",
                            summary=(
                                f"Unverified UTR {pdf_utr}: extracted from {ef.original_name}, "
                                f"but absent from bank ledger ({len(bank_by_utr)} UTRs checked)."
                            ),
                            evidence_pointers=[
                                EvidencePointer(
                                    file_id=ef.file_id,
                                    original_name=ef.original_name,
                                    sha256=ef.sha256_hash,
                                    locator="page:1,text",
                                    raw_excerpt=f"Claimed UTR={pdf_utr}, Amount=INR {pdf_amt}",
                                )
                            ],
                            metadata={"utr_ref": pdf_utr, "claimed_inr": pdf_amt},
                        )
                    )
                elif pdf_amt is not None:
                    b_amt, b_ev, b_ef = bank_by_utr[pdf_utr]
                    if abs(b_amt - pdf_amt) > 1.0:
                        findings.append(
                            Finding(
                                finding_id=f"FND-PDF-CONTRA-{ef.file_id}-{pdf_utr}",
                                category="CONTRADICTION",
                                is_alert=True,
                                confidence="HIGH",
                                summary=(
                                    f"Amount contradiction for {pdf_utr}: PDF {ef.original_name} claims INR {pdf_amt:,.2f}, "
                                    f"while bank ledger {b_ev.source_locator} records INR {b_amt:,.2f}."
                                ),
                                evidence_pointers=[
                                    EvidencePointer(
                                        file_id=ef.file_id,
                                        original_name=ef.original_name,
                                        sha256=ef.sha256_hash,
                                        locator="page:1,text",
                                        raw_excerpt=f"PDF {ef.original_name}: {pdf_utr} / INR {pdf_amt:,.2f}",
                                    ),
                                    EvidencePointer(
                                        file_id=b_ef.file_id,
                                        original_name=b_ef.original_name,
                                        sha256=b_ef.sha256_hash,
                                        locator=b_ev.source_locator,
                                        raw_excerpt=b_ev.raw_excerpt,
                                    ),
                                ],
                                metadata={"utr_ref": pdf_utr, "claimed_inr": pdf_amt, "ledger_inr": b_amt},
                            )
                        )

        # Stage 2F: Image EXIF, JFIF/DQT/Subsampling Spoof Audit & Pre-WhatsApp DJPEG Laundering Forensics
        for ef in evidence_map.values():
            if ef.source_type != "IMAGE":
                continue
            vault_img_path = Path(ef.vault_copy_path)
            raw_img_bytes = vault_img_path.read_bytes()
            with Image.open(vault_img_path) as img:
                w, h = img.size
                exif_len = len(img.getexif())

            jmeta = analyze_jpeg_forensics(raw_img_bytes, ef.original_name)
            is_jpeg = bool(jmeta.get("is_jpeg"))
            spoof_reasons: List[str] = list(jmeta.get("spoof_reasons") or [])
            editor_sigs: List[str] = list(jmeta.get("editor_signatures") or [])
            sof_type = str(jmeta.get("sof_type") or "NON_JPEG")
            subsampling = str(jmeta.get("chroma_subsampling") or "N/A")
            est_q2 = jmeta.get("estimated_q2")
            est_q1 = jmeta.get("estimated_pre_wa_q1")
            djpeg_detected = bool(jmeta.get("djpeg_detected"))
            wa_compat = bool(jmeta.get("wa_profile_compatible"))
            laundered_patch = jmeta.get("laundered_patch")

            is_wa_sig = bool(re.search(r"-wa\d+", ef.original_name, re.IGNORECASE)) or (
                exif_len == 0 and max(w, h) <= 1600
            )

            base_img_meta: Dict[str, Any] = {
                "width": w,
                "height": h,
                "exif_count": exif_len,
                "has_exif": exif_len > 0 or bool(jmeta.get("has_exif_app1")),
                "sof_type": sof_type,
                "chroma_subsampling": subsampling,
                "estimated_q2": est_q2,
                "wa_profile_compatible": wa_compat,
                "djpeg_detected": djpeg_detected,
                "estimated_pre_wa_q1": est_q1,
            }

            if spoof_reasons:
                has_editor = len(editor_sigs) > 0
                findings.append(
                    Finding(
                        finding_id=f"FND-IMG-{ef.file_id}",
                        category="METADATA_TAMPER",
                        is_alert=True,
                        confidence="HIGH" if has_editor else "MEDIUM",
                        uncertainty_reason=(
                            None
                            if has_editor
                            else "JPEG bitstream parameters contradict standard WhatsApp media transcoding; verify whether the file was renamed or exported from an editor."
                        ),
                        summary=(
                            f"JPEG bitstream anomaly in {ef.original_name} ({w}x{h}, {sof_type}, {subsampling}"
                            f"{f', Q≈{est_q2}' if est_q2 else ''}): {'; '.join(spoof_reasons)}."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator="image:jpeg_dqt_sof_markers",
                                raw_excerpt=(
                                    f"SOF={sof_type}, Chroma={subsampling}, Q2={est_q2}, "
                                    f"EXIF={exif_len}, Reasons={' | '.join(spoof_reasons)}"
                                ),
                            )
                        ],
                        metadata={
                            **base_img_meta,
                            "producer": ", ".join(editor_sigs) if has_editor else "Non-WhatsApp JPEG Encoder",
                            "spoof_reasons": spoof_reasons,
                        },
                    )
                )
            elif exif_len == 0 and (is_wa_sig or wa_compat):
                q1_clause = (
                    f" Double-JPEG DCT comb recovered pre-recompression quality Q1≈{est_q1} -> Q2≈{est_q2}."
                    if (djpeg_detected and est_q1 and est_q2)
                    else ""
                )
                bitstream_tag = (
                    f"{sof_type}, {subsampling}, Q≈{est_q2}" if is_jpeg and est_q2 else f"EXIF tags={exif_len}"
                )
                findings.append(
                    Finding(
                        finding_id=f"FND-IMG-{ef.file_id}",
                        category="BENIGN_REENCODE_WARNING",
                        is_alert=False,
                        confidence="INCONCLUSIVE",
                        uncertainty_reason=(
                            "WhatsApp strips EXIF/editor tags and re-encodes JPEGs into JFIF; missing EXIF neither proves "
                            "tampering nor guarantees authenticity. Cross-check OCR amounts/UTRs against bank records."
                        ),
                        summary=(
                            f"{ef.original_name} ({w}x{h}, {bitstream_tag}) matches stripped-EXIF messaging JFIF profile."
                            f"{q1_clause} Verify transaction against Bank Statement CSV."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator="image:exif_jfif_dqt_header",
                                raw_excerpt=(
                                    f"Dimensions={w}x{h}, EXIF_count={exif_len}, SOF={sof_type}, "
                                    f"Chroma={subsampling}, Q2={est_q2}, PreWA_Q1={est_q1 or 'NONE'}"
                                ),
                            )
                        ],
                        metadata=base_img_meta,
                    )
                )

            if isinstance(laundered_patch, dict):
                px = laundered_patch["x_px"]
                py = laundered_patch["y_px"]
                pw = laundered_patch["w_px"]
                ph = laundered_patch["h_px"]
                eff_d = laundered_patch["effect_size_d"]
                findings.append(
                    Finding(
                        finding_id=f"FND-DJPEG-{ef.file_id}",
                        category="PIXEL_FORENSIC_ANOMALY",
                        is_alert=True,
                        confidence="UNCERTAIN",
                        uncertainty_reason=(
                            "8x8 DCT Double-Quantization mismatch indicates a localized single-compressed patch inside a "
                            "double-compressed background (consistent with editing prior to WhatsApp re-encoding), but is a "
                            "statistical indicator requiring visual & ledger corroboration."
                        ),
                        summary=(
                            f"Pre-recompression edit indicator in {ef.original_name}: background exhibits Double-JPEG "
                            f"quantization (Q1≈{est_q1} -> Q2≈{est_q2}) while patch ({px},{py},{pw}x{ph}) lacks primary Q1 "
                            f"comb artifacts (d={eff_d})."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator=f"image:dct_dq_x{px}_y{py}_{pw}x{ph}",
                                raw_excerpt=(
                                    f"PreWA_Q1≈{est_q1} -> Q2≈{est_q2} | SingleQ_Patch=({px},{py},{pw}x{ph}) | "
                                    f"PatchLogOdds={laundered_patch['patch_sq_log_odds']} vs BG={laundered_patch['bg_dq_median_log_odds']} (d={eff_d})"
                                ),
                            )
                        ],
                        metadata={
                            **base_img_meta,
                            "anomaly_type": "DJPEG_LAUNDERING_MISMATCH",
                            "laundered_patch": laundered_patch,
                        },
                    )
                )

        # Stage 2G: 50 Hz ENF Audio Timestamp Recovery & Splice Detection
        for ef in evidence_map.values():
            if ef.source_type != "AUDIO_WAV":
                continue
            trace = extract_enf_trace(Path(ef.vault_copy_path))
            if not trace.has_reliable_enf:
                findings.append(
                    Finding(
                        finding_id=f"FND-ENF-LOW-{ef.file_id}",
                        category="ENF_LOW_SNR_INCONCLUSIVE",
                        is_alert=False,
                        confidence="INCONCLUSIVE",
                        uncertainty_reason="Outdoor/noisy audio lacks reliable 50/100/150 Hz mains hum; timestamp recovery suppressed to avoid guessing.",
                        summary=(
                            f"{ef.original_name}: ENF signal buried/absent (best harmonic {trace.harmonic_used_hz} Hz, "
                            f"median SNR={trace.snr_db_median:.1f} dB < 6.5 dB threshold). Marked Inconclusive."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator="audio:0s-end",
                                raw_excerpt=f"BestHarmonic={trace.harmonic_used_hz}Hz, Median_SNR={trace.snr_db_median:.2f}dB, Reliable=False",
                            )
                        ],
                        metadata={"snr_db_median": trace.snr_db_median, "harmonic_used_hz": trace.harmonic_used_hz},
                    )
                )
                enf_details[ef.original_name] = {
                    "snr_db_median": trace.snr_db_median,
                    "harmonic_used_hz": trace.harmonic_used_hz,
                    "reliable": False,
                }
                continue

            splices = detect_enf_splices(trace.times_sec, trace.freqs_hz)
            seg_end = len(trace.freqs_hz) - 2
            if splices:
                first_cut_idx = min(
                    range(len(trace.times_sec)),
                    key=lambda idx: abs(trace.times_sec[idx] - splices[0].cut_sec),
                )
                seg_end = max(20, first_cut_idx - 4)

            match = (
                match_enf_to_grid(trace.times_sec, trace.freqs_hz, grid_freqs, grid_timestamps, 2, seg_end, min_corr_r=0.75)
                if grid_freqs
                else None
            )
            sig = (
                grid_match_significance(trace.freqs_hz, grid_freqs, 2, seg_end)
                if grid_freqs
                else {}
            )
            assessment = assess_enf(trace, splices)

            enf_details[ef.original_name] = {
                "snr_db_median": trace.snr_db_median,
                "harmonic_used_hz": trace.harmonic_used_hz,
                "reliable": True,
                "assessment_verdict": assessment.get("verdict"),
                "times_sec": trace.times_sec,
                "freqs_hz": trace.freqs_hz,
                "splices": [{"cut_sec": s.cut_sec, "delta_hz": s.delta_hz} for s in splices],
                "match": {
                    "matched": match.matched if match else False,
                    "matched_start_iso": match.matched_start_iso if match else None,
                    "correlation_r": match.correlation_r if match else 0.0,
                    "offset_sec": match.offset_sec if match else None,
                    "p_value": sig.get("p_value"),
                    "z_score": sig.get("z"),
                    "n_windows": sig.get("n_windows"),
                },
            }

            if grid_freqs and not (match and match.matched):
                findings.append(
                    Finding(
                        finding_id=f"FND-ENF-NOCORR-{ef.file_id}",
                        category="ENF_LOW_SNR_INCONCLUSIVE",
                        is_alert=False,
                        confidence="INCONCLUSIVE",
                        uncertainty_reason="ENF correlation with reference grid fell below r=0.75 threshold; timestamp suppressed.",
                        summary=(
                            f"{ef.original_name}: Grid correlation inconclusive (r={match.correlation_r if match else 0.0:.3f} < 0.75)."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator="audio:0s-end",
                                raw_excerpt=f"Harmonic={trace.harmonic_used_hz}Hz, Best_r={match.correlation_r if match else 0.0:.4f}",
                            )
                        ],
                        metadata={"snr_db_median": trace.snr_db_median, "harmonic_used_hz": trace.harmonic_used_hz},
                    )
                )
                continue

            if match and match.matched and match.matched_start_iso:
                rec_ist = datetime.fromisoformat(match.matched_start_iso)
                rec_utc = rec_ist.astimezone(timezone.utc)
                ev = TimelineEvent(
                    event_id=f"EV-ENF-{ef.file_id}",
                    file_id=ef.file_id,
                    source_type=ef.source_type,
                    source_locator=f"audio:0s-{int(trace.times_sec[-1])}s",
                    raw_excerpt=f"{trace.harmonic_used_hz}Hz ENF match r={match.correlation_r:.4f} -> {match.matched_start_iso}",
                    ts_raw="METADATA_STRIPPED",
                    ts_utc=rec_utc.isoformat(),
                    tz_confidence="ENF_VERIFIED",
                    event_type="AUDIO_ENF_RECOVERED",
                )
                events.append(ev)
                findings.append(
                    Finding(
                        finding_id=f"FND-ENF-TS-{ef.file_id}",
                        category="ENF_TIMESTAMP_RECOVERED",
                        is_alert=True,
                        confidence="HIGH",
                        summary=(
                            f"{ef.original_name} lacked file timestamps, but {trace.harmonic_used_hz} Hz ENF matched reference mains log "
                            f"at {match.matched_start_iso} (Pearson r={match.correlation_r:.4f}, SNR={trace.snr_db_median:.1f} dB)."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator=f"audio:sec_2-{seg_end}@{trace.harmonic_used_hz}Hz",
                                raw_excerpt=f"ENF_Harmonic={trace.harmonic_used_hz}Hz, SNR={trace.snr_db_median:.1f}dB, Grid_r={match.correlation_r:.4f}, Match={match.matched_start_iso}",
                            )
                        ],
                        metadata={
                            "matched_start_iso": match.matched_start_iso,
                            "correlation_r": match.correlation_r,
                            "harmonic_used_hz": trace.harmonic_used_hz,
                        },
                    )
                )

            for sp_idx, sp in enumerate(splices, start=1):
                findings.append(
                    Finding(
                        finding_id=f"FND-ENF-CUT-{ef.file_id}-{sp_idx}",
                        category="ENF_SPLICE_DETECTED",
                        is_alert=True,
                        confidence="MEDIUM",
                        uncertainty_reason=(
                            "An ENF step discontinuity can stem from audio splicing, recorder pause-resume, VoIP/codec frame drop, "
                            "or local grid transient; corroborate with waveform phase and container metadata."
                        ),
                        summary=(
                            f"Candidate ENF discontinuity in {ef.original_name} near t={sp.cut_sec:.1f}s "
                            f"(50 Hz grid jump Δf={sp.delta_hz:.4f} Hz: {sp.freq_before:.3f} -> {sp.freq_after:.3f} Hz; corroborate before attributing tamper)."
                        ),
                        evidence_pointers=[
                            EvidencePointer(
                                file_id=ef.file_id,
                                original_name=ef.original_name,
                                sha256=ef.sha256_hash,
                                locator=f"audio:sec_{sp.cut_sec:.1f}",
                                raw_excerpt=f"ENF discontinuity at {sp.cut_sec:.1f}s: {sp.freq_before:.4f}Hz -> {sp.freq_after:.4f}Hz (delta={sp.delta_hz:.4f}Hz)",
                            )
                        ],
                        metadata={"cut_sec": sp.cut_sec, "delta_hz": sp.delta_hz},
                    )
                )

        # Stage 2H: Video Container GPS / Encoder, ISO-BMFF Bitstream, Double-GOP & 50 Hz Optical-Audio Audit
        for ef in evidence_map.values():
            if ef.source_type != "VIDEO_MP4":
                continue
            vmeta = _inspect_video_container(Path(ef.vault_copy_path))
            gps_val = vmeta["gps_coordinates"]
            enc_str = ", ".join(vmeta["encoder_signatures"])
            is_leak = bool(gps_val)
            g1 = vmeta.get("recovered_pre_transcode_gop_g1")
            g2 = vmeta.get("secondary_gop_g2")
            avc_label = vmeta.get("avc_profile_name")
            gop_clause = (
                f" Double-GOP ghost recovered: G1≈{g1}f inside G2={g2}f (z={vmeta.get('double_gop_z')})."
                if g1 and g2
                else (f" Keyframe GOP G2={g2}f." if g2 else "")
            )
            avc_clause = f" [{avc_label}]" if avc_label else ""
            findings.append(
                Finding(
                    finding_id=f"FND-VID-{ef.file_id}",
                    category="VIDEO_GRID_PRIVACY_AUDIT",
                    is_alert=is_leak,
                    confidence="HIGH" if is_leak else ("UNCERTAIN" if g1 else "INCONCLUSIVE"),
                    uncertainty_reason=(
                        None
                        if is_leak
                        else "Container GPS atom absent/stripped; inspect ISO-BMFF GOP/SEI bitstream and Live 0.5x Video 50/60 Hz Grid HUD."
                    ),
                    summary=(
                        f"Video {ef.original_name}{avc_clause} exposes embedded ISO-6709 GPS coordinates ({gps_val}) via {enc_str}.{gop_clause}"
                        if is_leak
                        else f"Video {ef.original_name}{avc_clause} container GPS stripped ({enc_str}).{gop_clause} Inspect 50/100 Hz audio & rolling-shutter grid lock."
                    ),
                    evidence_pointers=[
                        EvidencePointer(
                            file_id=ef.file_id,
                            original_name=ef.original_name,
                            sha256=ef.sha256_hash,
                            locator=f"mp4:byte_{vmeta['gps_byte_offset']}" if is_leak else "mp4:moov/udta+stbl",
                            raw_excerpt=(
                                f"GPS={gps_val or 'STRIPPED'} | Encoder={enc_str} | "
                                f"Profile={avc_label or 'n/a'} | G2={g2 or 'n/a'} | G1_ghost={g1 or 'NONE'}"
                            ),
                        )
                    ],
                    metadata=vmeta,
                )
            )

        # Enrich every finding with balanced competing hypotheses ("The Other Side") & model card
        for fnd in findings:
            if "other_side" not in fnd.metadata:
                fnd.metadata["other_side"] = build_other_side(fnd.category, fnd.metadata)
            if "model_card" not in fnd.metadata:
                fnd.metadata["model_card"] = build_model_card(fnd.category)

        # Persist timeline & findings
        for ev in events:
            conn.execute(
                "INSERT INTO timeline_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    ev.event_id,
                    ev.file_id,
                    ev.source_type,
                    ev.source_locator,
                    ev.raw_excerpt,
                    ev.ts_raw,
                    ev.ts_utc,
                    ev.tz_confidence,
                    ev.actor_from,
                    ev.actor_to,
                    ev.amount_inr,
                    ev.utr_ref,
                    ev.event_type,
                ),
            )
        for fnd in findings:
            conn.execute(
                "INSERT INTO findings VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    fnd.finding_id,
                    fnd.category,
                    1 if fnd.is_alert else 0,
                    fnd.confidence,
                    fnd.uncertainty_reason,
                    fnd.summary,
                    json.dumps([p.model_dump() for p in fnd.evidence_pointers]),
                    json.dumps(fnd.metadata),
                ),
            )
        conn.commit()
    finally:
        conn.close()

    return {
        "case_id": case_id,
        "evidence_files": [ef.model_dump() for ef in evidence_map.values()],
        "events": [ev.model_dump() for ev in events],
        "findings": [f.model_dump() for f in findings],
        "enf_details": enf_details,
    }


def record_review_decision(
    db_path: Path,
    finding_id: str,
    reviewer_id: str,
    action: Literal["CONFIRMED", "EDITED", "REJECTED_FALSE_ALARM", "DISMISSED_BENIGN", "MARKED_INCONCLUSIVE"],
    note: str,
) -> ReviewDecision:
    """Append a SHA-256 hash-chained human verification decision to SQLite."""
    for field_name, val in (("finding_id", finding_id), ("reviewer_id", reviewer_id), ("note", note)):
        if "|" in val:
            raise ValueError(f"{field_name} cannot contain reserved hash-chain delimiter '|'")
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    try:
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_review_prev_hash ON review_decisions(prev_hash)")
        conn.execute("BEGIN IMMEDIATE")
        cur = conn.execute("SELECT entry_hash FROM review_decisions ORDER BY seq DESC LIMIT 1")
        row = cur.fetchone()
        prev_hash = row[0] if row else "GENESIS_00000000"
        decided_at = datetime.now(timezone.utc).isoformat()
        decision_id = f"DEC-{hashlib.sha256(f'{finding_id}:{decided_at}'.encode()).hexdigest()[:10]}"
        payload = f"{decision_id}|{finding_id}|{reviewer_id}|{action}|{note}|{decided_at}|{prev_hash}"
        entry_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        conn.execute(
            """
            INSERT INTO review_decisions (decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (decision_id, finding_id, reviewer_id, action, note, decided_at, prev_hash, entry_hash),
        )
        conn.commit()
        return ReviewDecision(
            decision_id=decision_id,
            finding_id=finding_id,
            reviewer_id=reviewer_id,
            action=action,
            note=note,
            decided_at_utc=decided_at,
            prev_hash=prev_hash,
            entry_hash=entry_hash,
        )
    finally:
        conn.close()


def verify_audit_chain(db_path: Path) -> bool:
    """Recompute and verify integrity of the entire append-only review audit chain."""
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            "SELECT decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash "
            "FROM review_decisions ORDER BY seq ASC"
        ).fetchall()
        expected_prev = "GENESIS_00000000"
        for decision_id, finding_id, reviewer_id, action, note, decided_at, prev_hash, entry_hash in rows:
            if prev_hash != expected_prev:
                return False
            payload = f"{decision_id}|{finding_id}|{reviewer_id}|{action}|{note}|{decided_at}|{prev_hash}"
            recomputed = hashlib.sha256(payload.encode("utf-8")).hexdigest()
            if recomputed != entry_hash:
                return False
            expected_prev = entry_hash
        return True
    finally:
        conn.close()
