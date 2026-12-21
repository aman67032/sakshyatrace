"""FastAPI endpoint tests for SakshyaTrace workbench backend."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.api import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("SAKSHYA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("SAKSHYA_VAULT_DIR", str(tmp_path / "vault"))
    monkeypatch.setenv("SAKSHYA_RESULTS_DIR", str(tmp_path / "results"))
    with TestClient(app) as tc:
        yield tc


def test_health_and_case_payload(client: TestClient):
    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["audit_chain_valid"] is True

    r = client.get("/api/case")
    assert r.status_code == 200
    data = r.json()
    assert data["case_id"] == "CASE-SYN-001"
    assert data["metrics"]["files_count"] == 8
    assert data["metrics"]["events_count"] == 37
    assert data["metrics"]["findings_count"] == 9
    assert data["metrics"]["source_linkage_pct"] == 100.0
    assert data["enf_plot"]["correlation_r"] >= 0.90


def test_review_submission_and_audit_export(client: TestClient):
    case = client.get("/api/case").json()
    first_id = case["findings"][0]["finding_id"]

    res = client.post(
        f"/api/findings/{first_id}/review",
        json={"reviewer_id": "IO_TEST_01", "action": "CONFIRMED", "note": "Verified raw row"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["audit_chain_valid"] is True
    assert len(body["reviews"]) == 1
    assert body["reviews"][0]["finding_id"] == first_id

    exp = client.get("/api/audit/export")
    assert exp.status_code == 200
    dossier = exp.json()
    assert dossier["audit_chain_valid"] is True
    assert len(dossier["hash_chained_review_decisions"]) == 1


def test_review_unknown_finding_returns_404(client: TestClient):
    res = client.post(
        "/api/findings/DOES-NOT-EXIST/review",
        json={"reviewer_id": "IO_TEST_01", "action": "CONFIRMED", "note": ""},
    )
    assert res.status_code == 404


def test_raw_file_serving_and_404(client: TestClient):
    ok = client.get("/api/files/F001/raw")
    assert ok.status_code == 200
    assert len(ok.content) > 0

    missing = client.get("/api/files/UNKNOWN/raw")
    assert missing.status_code == 404


def test_upload_arbitrary_whatsapp_and_mp4(client: TestClient):
    wa_bytes = "14/10/2026, 06:10 pm - Scammer: Bhai 3 peti bhej de turant\n".encode("utf-8")
    up = client.post("/api/case/upload", files={"file": ("scam_export_custom.txt", wa_bytes, "text/plain")})
    assert up.status_code == 200
    payload = up.json()
    assert any(f["original_name"] == "scam_export_custom.txt" for f in payload["evidence_files"])
    assert any(
        f["category"] == "CODED_SLANG_CLAIM" and "3 peti" in f["summary"] for f in payload["findings"]
    )


def test_security_guards_reanalyze_size_limit_and_token(client: TestClient, monkeypatch):
    # 1. Reanalyze requires x-confirm-reset: true
    r_no_hdr = client.post("/api/case/reanalyze")
    assert r_no_hdr.status_code == 400

    # 2. Oversized upload returns 413
    monkeypatch.setenv("SAKSHYA_MAX_UPLOAD_MB", "1")
    big_bytes = b"x" * (1024 * 1024 + 64)
    r_big = client.post("/api/case/upload", files={"file": ("big.txt", big_bytes, "text/plain")})
    assert r_big.status_code == 413

    # 3. Optional token enforcement blocks unauthenticated requests
    monkeypatch.setenv("SAKSHYA_INVESTIGATOR_TOKEN", "secret-io-key")
    assert client.get("/api/case").status_code == 401
    assert client.get("/api/case", headers={"Authorization": "Bearer secret-io-key"}).status_code == 200
