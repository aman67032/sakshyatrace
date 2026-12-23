"""FastAPI backend exposing the SakshyaTrace forensic & 50 Hz ENF engine."""

from __future__ import annotations

import csv
import hashlib
import json
import mimetypes
import os
import re
import sqlite3
import sys
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parents[1]
PROTOTYPE_DIR = ROOT_DIR / "prototype"
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from engine import record_review_decision, run_case_analysis, verify_audit_chain
from generate_synthetic_case import generate_case
from audio_asr import is_asr_available, transcribe_and_scan_audio
from intelligence import build_media_consistency_matrix, reconstruct_scam_playbook
from verify_bundle import compute_bundle_anchor

CASE_ID = "CASE-SYN-001"
ALLOWED_UPLOAD_EXTS = {
    ".csv", ".tsv", ".xlsx", ".xls", ".ods", ".txt", ".pdf", ".docx", ".eml",
    ".json", ".jsonl", ".xml", ".zip", ".jpg", ".jpeg", ".png", ".webp", ".bmp",
    ".wav", ".mp4", ".mov", ".webm",
}
_STATE_LOCK = threading.Lock()


def _paths() -> Dict[str, Path]:
    on_vercel = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
    default_data = "/tmp/sakshya_data" if on_vercel else str(PROTOTYPE_DIR / "data" / "case_syn_001")
    default_vault = "/tmp/sakshya_vault" if on_vercel else str(PROTOTYPE_DIR / "vault")
    default_results = "/tmp/sakshya_results" if on_vercel else str(PROTOTYPE_DIR / "results")
    data_dir = Path(os.environ.get("SAKSHYA_DATA_DIR", default_data))
    vault_dir = Path(os.environ.get("SAKSHYA_VAULT_DIR", default_vault))
    results_dir = Path(os.environ.get("SAKSHYA_RESULTS_DIR", default_results))
    return {
        "data_dir": data_dir,
        "vault_dir": vault_dir,
        "results_dir": results_dir,
        "db_path": results_dir / "workbench.db",
        "state_path": results_dir / "workbench_state.json",
    }


def _build_enf_plot(data_dir: Path, state: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    enf_details = state.get("enf_details", {})
    call_detail = enf_details.get("real_whu_spliced_call.wav")
    if not call_detail:
        # Fallback to first reliable WAV if user uploaded another WAV
        for detail in enf_details.values():
            if detail.get("reliable"):
                call_detail = detail
                break
    if not call_detail:
        return None

    h0_detail = enf_details.get("real_whu_h0_no_enf.wav", {})
    gt_path = data_dir / "ground_truth.json"
    gt = json.loads(gt_path.read_text(encoding="utf-8")) if gt_path.exists() else {}

    pre_ref: List[float] = []
    post_ref: List[float] = []
    grid_csv = data_dir / "real_grid_ref_whu.csv"
    if grid_csv.exists():
        with grid_csv.open("r", encoding="utf-8") as f:
            grid_vals = [float(r["grid_freq_hz"]) for r in csv.DictReader(f)]
        ref_off = int(gt.get("true_ref_offset_sec", gt.get("t1_sec_in_003", 41)))
        t2 = int(gt.get("t2_sec_in_003", 455))
        pre_ref = grid_vals[ref_off : ref_off + 90]
        post_ref = grid_vals[max(0, t2 - 4) : max(0, t2 - 4) + 90]

    splices = call_detail.get("splices", [])
    match = call_detail.get("match", {})
    return {
        "times_sec": call_detail.get("times_sec", []),
        "extracted_freqs_hz": call_detail.get("freqs_hz", []),
        "pre_ref_freqs_hz": pre_ref,
        "post_ref_freqs_hz": post_ref,
        "correlation_r": match.get("correlation_r"),
        "matched_start_iso": match.get("matched_start_iso"),
        "harmonic_used_hz": call_detail.get("harmonic_used_hz"),
        "call_snr_db": call_detail.get("snr_db_median"),
        "h0_snr_db": h0_detail.get("snr_db_median"),
        "splice_sec": splices[0]["cut_sec"] if splices else None,
        "source_dataset": gt.get("source_repo", "ghua-ac/ENF-WHU-Dataset (MIT License)"),
    }


def _ensure_initialized(force_reanalyze: bool = False, preserve_reviews: bool = False) -> Dict[str, Any]:
    with _STATE_LOCK:
        p = _paths()
        p["results_dir"].mkdir(parents=True, exist_ok=True)
        if not (p["data_dir"] / "bank_statement.csv").exists():
            generate_case(p["data_dir"])

        if force_reanalyze or not p["db_path"].exists() or not p["state_path"].exists():
            output = run_case_analysis(
                CASE_ID,
                p["data_dir"],
                p["vault_dir"],
                p["db_path"],
                preserve_reviews=preserve_reviews,
            )
            p["state_path"].write_text(json.dumps(output, indent=2), encoding="utf-8")
            return output

        return json.loads(p["state_path"].read_text(encoding="utf-8"))


def _fetch_reviews(db_path: Path) -> List[Dict[str, Any]]:
    if not db_path.exists():
        return []
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            "SELECT decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash "
            "FROM review_decisions ORDER BY seq ASC"
        ).fetchall()
        return [
            {
                "decision_id": r[0],
                "finding_id": r[1],
                "reviewer_id": r[2],
                "action": r[3],
                "note": r[4],
                "decided_at_utc": r[5],
                "prev_hash": r[6],
                "entry_hash": r[7],
            }
            for r in rows
        ]
    finally:
        conn.close()


def _compose_case_payload(state: Dict[str, Any]) -> Dict[str, Any]:
    p = _paths()
    reviews = _fetch_reviews(p["db_path"])
    latest_by_finding: Dict[str, Dict[str, Any]] = {}
    for rev in reviews:
        latest_by_finding[rev["finding_id"]] = rev

    enriched_findings = []
    for f in state.get("findings", []):
        copy_f = dict(f)
        copy_f["review_decision"] = latest_by_finding.get(f["finding_id"])
        enriched_findings.append(copy_f)

    linked_count = sum(
        1
        for f in enriched_findings
        if f.get("evidence_pointers")
        and all(ptr.get("sha256") and ptr.get("locator") and ptr.get("raw_excerpt") for ptr in f["evidence_pointers"])
    )
    findings_count = len(enriched_findings)
    alerts_count = sum(1 for f in enriched_findings if f.get("is_alert"))
    audit_valid = verify_audit_chain(p["db_path"]) if p["db_path"].exists() else True

    return {
        "case_id": state["case_id"],
        "evidence_files": state.get("evidence_files", []),
        "events": state.get("events", []),
        "findings": enriched_findings,
        "reviews": reviews,
        "audit_chain_valid": audit_valid,
        "enf_plot": _build_enf_plot(p["data_dir"], state),
        "metrics": {
            "files_count": len(state.get("evidence_files", [])),
            "events_count": len(state.get("events", [])),
            "findings_count": findings_count,
            "alerts_count": alerts_count,
            "controls_count": findings_count - alerts_count,
            "source_linkage_pct": round(100.0 * linked_count / max(1, findings_count), 1),
            "reviewed_count": len(latest_by_finding),
        },
    }


class ReviewRequest(BaseModel):
    reviewer_id: str = Field(..., min_length=2, max_length=64)
    action: Literal["CONFIRMED", "EDITED", "REJECTED_FALSE_ALARM", "DISMISSED_BENIGN", "MARKED_INCONCLUSIVE"]
    note: str = Field(default="", max_length=500)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        if not (os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV")):
            _ensure_initialized(force_reanalyze=False)
    except Exception:
        pass
    yield


app = FastAPI(title="SakshyaTrace Forensic Workbench API", version="1.0.0", lifespan=lifespan)

_extra_origins = [
    o.strip() for o in os.environ.get("SAKSHYA_CORS_ORIGINS", "").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://sakshyatrace.vercel.app",
        *_extra_origins,
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "SakshyaTrace Forensic & ENF API",
        "health": "/api/health",
        "audio_scan": "/api/audio/scan",
    }


@app.get("/api/health")
def health() -> Dict[str, Any]:
    import shutil

    p = _paths()
    db_valid = verify_audit_chain(p["db_path"]) if p["db_path"].exists() else True
    return {
        "status": "ok",
        "engine_mode": "LOCAL_PYTHON_FSL",
        "ocr_available": shutil.which("tesseract") is not None,
        "asr_available": is_asr_available(),
        "case_id": CASE_ID,
        "offline_mode": True,
        "audit_chain_valid": db_valid,
    }


def _require_optional_token(authorization: Optional[str] = Header(default=None)) -> None:
    expected = os.environ.get("SAKSHYA_INVESTIGATOR_TOKEN", "").strip()
    if not expected:
        return
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Bearer token required.")
    presented = authorization[7:].strip()
    import hmac
    if not hmac.compare_digest(presented, expected):
        raise HTTPException(status_code=401, detail="Invalid investigator token.")


@app.get("/api/case", dependencies=[Depends(_require_optional_token)])
def get_case() -> Dict[str, Any]:
    state = _ensure_initialized(force_reanalyze=False)
    return _compose_case_payload(state)


@app.post("/api/case/reanalyze", dependencies=[Depends(_require_optional_token)])
def reanalyze_case(x_confirm_reset: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if x_confirm_reset != "true":
        raise HTTPException(status_code=400, detail="Destructive reset requires x-confirm-reset: true header.")
    state = _ensure_initialized(force_reanalyze=True)
    return _compose_case_payload(state)


@app.post("/api/case/upload", dependencies=[Depends(_require_optional_token)])
async def upload_evidence(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(file.filename).name)
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported evidence file extension: {ext}")

    max_bytes = int(os.environ.get("SAKSHYA_MAX_UPLOAD_MB", "25")) * 1024 * 1024
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await file.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Upload exceeds {max_bytes // (1024 * 1024)} MB limit.",
            )
        chunks.append(chunk)

    raw_bytes = b"".join(chunks)
    p = _paths()
    p["data_dir"].mkdir(parents=True, exist_ok=True)
    dest = p["data_dir"] / safe_name
    if dest.exists():
        short_sha = hashlib.sha256(raw_bytes).hexdigest()[:8]
        stem = Path(safe_name).stem
        dest = p["data_dir"] / f"{stem}_{short_sha}{ext}"
    dest.write_bytes(raw_bytes)

    state = _ensure_initialized(force_reanalyze=True, preserve_reviews=True)
    return _compose_case_payload(state)


@app.post("/api/findings/{finding_id}/review", dependencies=[Depends(_require_optional_token)])
def submit_review(finding_id: str, body: ReviewRequest) -> Dict[str, Any]:
    if "|" in body.reviewer_id or "|" in body.note or "|" in finding_id:
        raise HTTPException(
            status_code=400,
            detail="Pipe character '|' is reserved in the SHA-256 hash-chain ledger.",
        )
    state = _ensure_initialized(force_reanalyze=False)
    valid_ids = {f["finding_id"] for f in state.get("findings", [])}
    if finding_id not in valid_ids:
        raise HTTPException(status_code=404, detail=f"Finding {finding_id} not found")

    p = _paths()
    decision = record_review_decision(
        p["db_path"],
        finding_id=finding_id,
        reviewer_id=body.reviewer_id.strip(),
        action=body.action,
        note=body.note.strip() or f"{body.action} via Workbench UI",
    )
    reviews = _fetch_reviews(p["db_path"])
    return {
        "decision": decision.model_dump(),
        "audit_chain_valid": verify_audit_chain(p["db_path"]),
        "reviews": reviews,
    }


@app.get("/api/files/{file_id}/raw", dependencies=[Depends(_require_optional_token)])
def get_raw_vault_file(file_id: str) -> FileResponse:
    state = _ensure_initialized(force_reanalyze=False)
    match = next((f for f in state.get("evidence_files", []) if f["file_id"] == file_id), None)
    if not match:
        raise HTTPException(status_code=404, detail=f"Evidence file {file_id} not found")
    vault_path = Path(match["vault_copy_path"])
    if not vault_path.is_file():
        raise HTTPException(status_code=404, detail=f"Vault copy missing for {file_id}")
    mime, _ = mimetypes.guess_type(match["original_name"])
    return FileResponse(
        path=str(vault_path),
        media_type=mime or "application/octet-stream",
        filename=match["original_name"],
        content_disposition_type="inline",
    )


@app.get("/api/case/intelligence", dependencies=[Depends(_require_optional_token)])
def get_case_intelligence() -> Dict[str, Any]:
    state = _ensure_initialized(force_reanalyze=False)
    payload = _compose_case_payload(state)
    playbook = reconstruct_scam_playbook(payload["events"], payload["findings"])
    findings_by_file: Dict[str, List[Dict[str, Any]]] = {}
    for fnd in payload["findings"]:
        for ptr in fnd.get("evidence_pointers", []):
            findings_by_file.setdefault(ptr["file_id"], []).append(fnd)

    media_matrices = []
    for ef in payload["evidence_files"]:
        if ef["source_type"] not in ("IMAGE", "AUDIO_WAV", "VIDEO_MP4"):
            continue
        file_fnds = findings_by_file.get(ef["file_id"], [])
        img_fnd = next((f for f in file_fnds if f["finding_id"].startswith("FND-IMG-")), None)
        djpeg_fnd = next((f for f in file_fnds if f["finding_id"].startswith("FND-DJPEG-")), None)
        img_meta = (img_fnd or {}).get("metadata") or {}
        is_wa = (
            bool(img_meta.get("wa_profile_compatible"))
            if ef["source_type"] == "IMAGE" and img_fnd
            else "WA" in ef["original_name"].upper()
        )
        meta_status = (
            "SPOOFED_OR_EDITOR_BITSTREAM"
            if img_fnd and img_fnd["category"] == "METADATA_TAMPER"
            else None
        )
        ela_status = (
            f"DJPEG_SPLICE_CANDIDATE_Q1_{djpeg_fnd['metadata'].get('estimated_pre_wa_q1')}"
            if djpeg_fnd
            else None
        )
        media_matrices.append(
            build_media_consistency_matrix(
                file_name=ef["original_name"],
                source_type=ef["source_type"],
                is_whatsapp_reencoded=is_wa,
                metadata_status=meta_status,
                ela_status=ela_status,
            )
        )
    anchor = compute_bundle_anchor(payload)
    return {
        "case_id": payload["case_id"],
        "playbook": playbook,
        "media_matrices": media_matrices,
        "anchor_digest_sha256": anchor,
        "case_diary_shortcode": f"ST-{anchor[:12].upper()}",
    }


@app.post("/api/audio/scan", dependencies=[Depends(_require_optional_token)])
async def scan_audio_speech(file: UploadFile = File(...)) -> Dict[str, Any]:
    """Offline faster-whisper ('base') transcription + redacted PIN/OTP/CVV scanner."""
    import tempfile

    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(file.filename).name)
    ext = Path(safe_name).suffix.lower()
    if ext not in {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".mp4", ".mov", ".webm"}:
        raise HTTPException(status_code=400, detail=f"Unsupported audio/video extension: {ext}")
    if not is_asr_available():
        raise HTTPException(status_code=503, detail="faster-whisper is not installed locally.")

    max_bytes = int(os.environ.get("SAKSHYA_MAX_UPLOAD_MB", "25")) * 1024 * 1024
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await file.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail="Media exceeds upload size limit.")
        chunks.append(chunk)

    tmp_path: Optional[Path] = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tf:
            tf.write(b"".join(chunks))
            tmp_path = Path(tf.name)
        result = transcribe_and_scan_audio(tmp_path)
        result["file_name"] = safe_name
        return result
    finally:
        if tmp_path and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


@app.get("/api/audit/export", dependencies=[Depends(_require_optional_token)])
def export_audit() -> JSONResponse:
    state = _ensure_initialized(force_reanalyze=False)
    payload = _compose_case_payload(state)
    anchor = compute_bundle_anchor(payload)
    dossier = {
        "report_type": "SakshyaTrace BSA-2023 Sec. 63 Verification Dossier",
        "exported_at_utc": datetime.now(timezone.utc).isoformat(),
        "case_id": payload["case_id"],
        "audit_chain_valid": payload["audit_chain_valid"],
        "anchor_digest_sha256": anchor,
        "case_diary_shortcode": f"ST-{anchor[:12].upper()}",
        "metrics": payload["metrics"],
        "vault_files": [
            {
                "file_id": f["file_id"],
                "original_name": f["original_name"],
                "source_type": f["source_type"],
                "sha256_hash": f["sha256_hash"],
            }
            for f in payload["evidence_files"]
        ],
        "findings_with_provenance": payload["findings"],
        "hash_chained_review_decisions": payload["reviews"],
    }
    return JSONResponse(
        content=dossier,
        headers={"Content-Disposition": f'attachment; filename="{CASE_ID}_audit_dossier.json"'},
    )
