"""SakshyaTrace Local ENF Live & Forensic Visualization Studio (100% Offline).

Single-command local desktop web app on http://127.0.0.1:8765 (and LAN http://<IP>:8765):
  1. Live Hand-to-Hand 50 Hz Grid Monitor: receives live readings from Android Termux
     (POST /ingest) AND/OR toggles your Windows laptop mic directly from the UI, plotting
     real-time frequency & SNR curves with zero cloud dependency.
  2. Forensic Video/Audio Analyzer: upload any MP4/WAV, blindly match against either the
     105.75-min Collapsed Indian 50 Hz Reference or today's Live Stream CSV, detect
     multi-cut clock-offset jumps, and render interactive curves + downloadable PNG/JSON.

Usage:
  python prototype/live_enf_dashboard.py
"""

from __future__ import annotations

import csv
import io
import json
import subprocess
import sys
import tempfile
import threading
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

import numpy as np
import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, Response

PROTOTYPE_DIR = Path(__file__).resolve().parent
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from enf import _extract_single_harmonic, _read_wav_mono_float, detect_enf_splices, extract_fused_enf_trace
from live_enf_logger import (
    FS,
    HOP_SAMPLES,
    IST,
    WIN_SAMPLES,
    RollingEnfEstimator,
    build_ffmpeg_capture_cmd,
    list_windows_audio_devices,
)

LIVE_DIR = PROTOTYPE_DIR / "data" / "live_enf"
INDIA_REF_CSV = PROTOTYPE_DIR / "data" / "india_grid_ref_20261222.csv"

app = FastAPI(title="SakshyaTrace Local ENF Studio")

# In-memory rolling live buffers per device (last 300 readings = 5 minutes live view)
LIVE_HISTORY: Dict[str, Deque[Dict[str, Any]]] = {}
LATEST: Dict[str, Dict[str, Any]] = {}
LOCK = threading.Lock()

# Optional background laptop mic capture state
MIC_STATE: Dict[str, Any] = {"running": False, "stop_event": None, "thread": None, "device": None}


def _append_device_csv(device: str, row: Dict[str, Any]) -> Path:
    LIVE_DIR.mkdir(parents=True, exist_ok=True)
    safe_dev = "".join(c if c.isalnum() or c in "-_" else "_" for c in device)[:32] or "phone"
    day = datetime.now(IST).strftime("%Y%m%d")
    csv_path = LIVE_DIR / f"live_{safe_dev}_{day}.csv"
    is_new = not csv_path.exists() or csv_path.stat().st_size == 0
    with csv_path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["timestamp_utc", "timestamp_ist", "grid_freq_hz", "snr_db", "dominant_harmonic_hz", "device"],
        )
        if is_new:
            writer.writeheader()
        writer.writerow(
            {
                "timestamp_utc": row.get("timestamp_utc", ""),
                "timestamp_ist": row.get("timestamp_ist", ""),
                "grid_freq_hz": row.get("grid_freq_hz", ""),
                "snr_db": row.get("snr_db", ""),
                "dominant_harmonic_hz": row.get("dominant_harmonic_hz", ""),
                "device": safe_dev,
            }
        )
    return csv_path


def _record_live_point(device: str, data: Dict[str, Any]) -> None:
    pt = {
        "device": device,
        "timestamp_utc": str(data.get("timestamp_utc", datetime.now(timezone.utc).isoformat())),
        "timestamp_ist": str(data.get("timestamp_ist", datetime.now(IST).isoformat())),
        "grid_freq_hz": round(float(data["grid_freq_hz"]), 5),
        "snr_db": round(float(data.get("snr_db", 0.0)), 2),
        "dominant_harmonic_hz": int(data.get("dominant_harmonic_hz", 100)),
    }
    with LOCK:
        _append_device_csv(device, pt)
        if device not in LIVE_HISTORY:
            LIVE_HISTORY[device] = deque(maxlen=300)
        LIVE_HISTORY[device].append(pt)
        LATEST[device] = pt


def _preload_todays_live_csvs() -> None:
    if not LIVE_DIR.exists():
        return
    day = datetime.now(IST).strftime("%Y%m%d")
    for p in sorted(LIVE_DIR.glob(f"live_*_{day}.csv")):
        try:
            with p.open("r", encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            if not rows:
                continue
            dev = rows[-1].get("device") or p.stem.replace(f"_{day}", "").replace("live_", "")
            with LOCK:
                dq = LIVE_HISTORY.setdefault(dev, deque(maxlen=300))
                for r in rows[-300:]:
                    pt = {
                        "device": dev,
                        "timestamp_utc": r.get("timestamp_utc", ""),
                        "timestamp_ist": r.get("timestamp_ist", ""),
                        "grid_freq_hz": round(float(r["grid_freq_hz"]), 5),
                        "snr_db": round(float(r.get("snr_db", 0.0)), 2),
                        "dominant_harmonic_hz": int(float(r.get("dominant_harmonic_hz", 100))),
                    }
                    dq.append(pt)
                LATEST[dev] = dq[-1]
        except Exception:
            continue


def _laptop_mic_worker(stop_evt: threading.Event, device_name: Optional[str]) -> None:
    cmd = build_ffmpeg_capture_cmd("dshow", device_name)
    est = RollingEnfEstimator()
    buf = np.zeros(WIN_SAMPLES, dtype=np.float64)
    filled = 0
    bytes_per_hop = HOP_SAMPLES * 2
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None
    try:
        while not stop_evt.is_set():
            raw = proc.stdout.read(bytes_per_hop)
            if not raw or len(raw) < bytes_per_hop:
                break
            hop = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
            buf = np.roll(buf, -HOP_SAMPLES)
            buf[-HOP_SAMPLES:] = hop
            filled += HOP_SAMPLES
            if filled < WIN_SAMPLES:
                continue
            now_utc = datetime.now(timezone.utc)
            now_ist = now_utc.astimezone(IST)
            f_hz, snr, dom = est.estimate(buf)
            _record_live_point(
                "laptop",
                {
                    "timestamp_utc": now_utc.isoformat(),
                    "timestamp_ist": now_ist.isoformat(),
                    "grid_freq_hz": f_hz,
                    "snr_db": snr,
                    "dominant_harmonic_hz": dom,
                },
            )
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=2)
        except Exception:
            proc.kill()
        MIC_STATE["running"] = False


@app.post("/ingest")
def ingest_point(body: Dict[str, Any]) -> Dict[str, Any]:
    if "grid_freq_hz" not in body:
        raise HTTPException(status_code=400, detail="Missing grid_freq_hz")
    device = str(body.get("device", "phone1"))
    _record_live_point(device, body)
    return {"ok": True}


@app.get("/latest")
def get_latest() -> Dict[str, Any]:
    with LOCK:
        return dict(LATEST)


@app.get("/api/live/state")
def get_live_state() -> Dict[str, Any]:
    with LOCK:
        series = {dev: list(dq) for dev, dq in LIVE_HISTORY.items()}
        latest = dict(LATEST)
    ref_options = []
    if INDIA_REF_CSV.exists():
        ref_options.append({"id": "india_collapsed", "label": "Collapsed 3-Phone India 50 Hz Ref (105.75 min)"})
    if LIVE_DIR.exists():
        for p in sorted(LIVE_DIR.glob("live_*.csv"), reverse=True)[:5]:
            ref_options.append({"id": p.name, "label": f"Live CSV: {p.name}"})
    return {
        "latest": latest,
        "series": series,
        "mic_running": bool(MIC_STATE["running"]),
        "mic_device": MIC_STATE["device"],
        "reference_options": ref_options,
    }


@app.post("/api/live/mic/toggle")
def toggle_laptop_mic() -> Dict[str, Any]:
    if MIC_STATE["running"]:
        if MIC_STATE["stop_event"] is not None:
            MIC_STATE["stop_event"].set()
        MIC_STATE["running"] = False
        return {"mic_running": False, "mic_device": MIC_STATE["device"]}

    devs = list_windows_audio_devices()
    # Prefer Intel Microphone Array over Oculus virtual device if available
    chosen = next((d for d in devs if "Microphone Array" in d), devs[0] if devs else None)
    if not chosen:
        raise HTTPException(status_code=400, detail="No Windows microphone detected via ffmpeg dshow.")
    stop_evt = threading.Event()
    th = threading.Thread(target=_laptop_mic_worker, args=(stop_evt, chosen), daemon=True)
    MIC_STATE.update({"running": True, "stop_event": stop_evt, "thread": th, "device": chosen})
    th.start()
    return {"mic_running": True, "mic_device": chosen}


def _load_reference_csv(ref_id: str) -> tuple[np.ndarray, List[str], str]:
    path = INDIA_REF_CSV if ref_id == "india_collapsed" else (LIVE_DIR / ref_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Reference CSV not found: {ref_id}")
    with path.open("r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    # Keep reliable readings if snr_db column exists
    filtered = [r for r in rows if float(r.get("snr_db", 20.0)) >= 6.5]
    if len(filtered) < 15:
        filtered = rows

    # For collapsed 1-Hz reference CSV, return directly
    if ref_id == "india_collapsed":
        freqs = np.array([float(r["grid_freq_hz"]) for r in filtered], dtype=np.float64)
        ts = [r.get("timestamp_ist") or r.get("timestamp_utc") or "" for r in filtered]
        return freqs, ts, path.name

    # For live phone/laptop CSVs (irregular intervals / gaps), sort and resample onto a true 1-Hz grid
    pts: List[tuple[float, float]] = []
    for r in filtered:
        ts_str = r.get("timestamp_ist") or r.get("timestamp_utc") or ""
        try:
            pts.append((datetime.fromisoformat(ts_str).timestamp(), float(r["grid_freq_hz"])))
        except Exception:
            continue
    pts.sort(key=lambda x: x[0])
    if len(pts) < 2:
        freqs = np.array([p[1] for p in pts], dtype=np.float64)
        ts = [datetime.fromtimestamp(p[0], tz=IST).isoformat() for p in pts]
        return freqs, ts, path.name

    t0, t1 = int(pts[0][0]), int(pts[-1][0])
    grid_t = np.arange(t0, t1 + 1, dtype=np.float64)
    grid_f = np.full(len(grid_t), np.nan, dtype=np.float64)
    for i in range(len(pts) - 1):
        if 0.0 < pts[i + 1][0] - pts[i][0] <= 25.0:
            mask = (grid_t >= pts[i][0]) & (grid_t <= pts[i + 1][0])
            grid_f[mask] = np.interp(grid_t[mask], [pts[i][0], pts[i + 1][0]], [pts[i][1], pts[i + 1][1]])
    ts = [datetime.fromtimestamp(float(t), tz=IST).isoformat() for t in grid_t]
    return grid_f, ts, path.name


@app.post("/api/analyze")
async def analyze_media(
    file: UploadFile = File(...),
    ref_id: str = Form("india_collapsed"),
) -> Dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty file")
    suffix = Path(file.filename or "clip.mp4").suffix.lower() or ".mp4"

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        in_path = tmp / f"input{suffix}"
        wav_path = tmp / "audio_800.wav"
        in_path.write_bytes(raw_bytes)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(in_path), "-vn", "-ac", "1", "-ar", "800", "-sample_fmt", "s16", str(wav_path)],
            check=True,
        )
        fs, samples = _read_wav_mono_float(wav_path)
        dur = len(samples) / fs
        win_sec = 8.0 if dur >= 20 else 4.0
        fused = extract_fused_enf_trace(wav_path, win_sec=win_sec, hop_sec=1.0, harmonics=(1, 2, 3, 4))
        per_harm = {
            f"{k*50}Hz": round(float(np.median(_extract_single_harmonic(samples, fs, k, win_sec, 1.0, 65536)[2])), 2)
            for k in (1, 2, 3, 4)
        }

    ref_freqs, ref_ts, ref_name = _load_reference_csv(ref_id)
    seg = np.asarray(fused.freqs_hz, dtype=np.float64)
    m = len(seg)

    # Full-clip best match (RMSE + Pearson r)
    match_info: Dict[str, Any] = {"matched": False, "reference": ref_name}
    matched_ref_slice: List[float] = []
    clock_steps: List[Dict[str, Any]] = []

    if m >= 12 and len(ref_freqs) >= m and fused.has_reliable_enf:
        rs = np.full(len(ref_freqs) - m + 1, -1.0)
        rmses = np.full(len(ref_freqs) - m + 1, 9999.0)
        for i in range(len(rs)):
            w = ref_freqs[i : i + m]
            valid = ~np.isnan(w)
            if int(valid.sum()) < max(12, int(m * 0.6)):
                continue
            sv = seg[valid]
            wv = w[valid]
            sc = sv - np.mean(sv)
            wc = wv - np.mean(wv)
            sn = float(np.linalg.norm(sc))
            wn = float(np.linalg.norm(wc))
            if wn > 1e-12 and sn > 1e-12:
                rs[i] = float(np.dot(sc, wc) / (sn * wn))
            rmses[i] = float(np.sqrt(np.mean((sv - wv) ** 2)) * 1000.0)

        # Rank by lowest RMSE among high-r candidates when valid matches exist, preventing offset shape coincidences
        valid_idx = np.where(rmses < 9000.0)[0]
        if len(valid_idx) > 0:
            high_r = valid_idx[rs[valid_idx] >= 0.55]
            if len(high_r) > 0:
                bi = int(high_r[int(np.argmin(rmses[high_r]))])
            else:
                bi = int(valid_idx[int(np.argmax(rs[valid_idx]))])
        else:
            bi = 0

        best_r = float(rs[bi])
        best_rmse = float(rmses[bi])
        rm = rs.copy()
        rm[max(0, bi - 30) : min(len(rm), bi + 31)] = -1.0
        second_r = float(np.max(rm)) if len(rm) else 0.0
        valid_rs = rs[rs > -0.99]
        z = float((best_r - np.mean(valid_rs)) / (np.std(valid_rs) + 1e-12)) if len(valid_rs) > 1 else 0.0

        try:
            start_ist = (datetime.fromisoformat(ref_ts[bi]) - timedelta(seconds=win_sec / 2.0)).strftime(
                "%Y-%m-%d %H:%M:%S IST"
            )
        except Exception:
            start_ist = ref_ts[bi]

        matched_ref_slice = [
            round(float(v), 5) if not np.isnan(v) else round(float(seg[idx]), 5)
            for idx, v in enumerate(ref_freqs[bi : bi + m])
        ]
        match_info = {
            "matched": bool(best_r >= 0.55 and best_rmse <= 45.0),
            "reference": ref_name,
            "predicted_start_ist": start_ist,
            "pearson_r": round(best_r, 4),
            "second_best_r": round(second_r, 4),
            "peak_margin": round(best_r - second_r, 4),
            "rmse_mhz": round(best_rmse, 2),
            "z_score": round(z, 2),
        }

        # Sliding 60s window clock-offset step scan for multi-cut detection (clips >= 90s)
        if m >= 90 and len(ref_freqs) >= 120:
            win = 60
            base_off: Optional[int] = None
            for v in range(0, m - win + 1, 15):
                s = seg[v : v + win]
                best_b_r = -1.0
                best_b_idx = -1
                best_b_rmse = 9999.0
                for i in range(len(ref_freqs) - win + 1):
                    w = ref_freqs[i : i + win]
                    valid = ~np.isnan(w)
                    if int(valid.sum()) < int(win * 0.7):
                        continue
                    sv = s[valid]
                    wv = w[valid]
                    scw = sv - np.mean(sv)
                    wcw = wv - np.mean(wv)
                    denom = float(np.linalg.norm(scw)) * float(np.linalg.norm(wcw)) + 1e-12
                    r_val = float(np.dot(scw, wcw) / denom)
                    rmse_val = float(np.sqrt(np.mean((sv - wv) ** 2)) * 1000.0)
                    if r_val >= 0.80 and rmse_val < best_b_rmse:
                        best_b_r = r_val
                        best_b_idx = i
                        best_b_rmse = rmse_val
                if best_b_idx >= 0 and best_b_r >= 0.80 and best_b_rmse <= 30.0:
                    off_val = best_b_idx - v
                    if base_off is None:
                        base_off = off_val
                    clock_steps.append(
                        {
                            "video_sec": v + win // 2,
                            "cumulative_deleted_sec": int(off_val - base_off),
                            "r": round(best_b_r, 4),
                        }
                    )

    splices = [s.__dict__ for s in detect_enf_splices(fused.times_sec, fused.freqs_hz)]
    return {
        "file_name": file.filename,
        "duration_sec": round(dur, 2),
        "fused_snr_db": fused.snr_db_median,
        "dominant_harmonic_hz": fused.harmonic_used_hz,
        "has_reliable_enf": fused.has_reliable_enf,
        "per_harmonic_snr_db": per_harm,
        "times_sec": fused.times_sec,
        "freqs_hz": fused.freqs_hz,
        "matched_ref_hz": matched_ref_slice,
        "match": match_info,
        "classical_splices": splices,
        "clock_steps": clock_steps,
    }


DASHBOARD_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SakshyaTrace — Local ENF Live & Forensic Studio</title>
  <style>
    :root {
      --bg: #f4f5f7; --surface: #ffffff; --subtle: #fafbfc; --line: #e3e6eb; --line-strong: #cdd3dc;
      --ink: #0f172a; --ink2: #334155; --muted: #64748b; --navy: #1a3e6f; --teal: #0e6b7e;
      --red: #b91c1c; --green: #166534; --amber: #b45309;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); }
    header { background: var(--surface); border-bottom: 1px solid var(--line-strong); padding: 14px 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
    .brand { font-weight: 700; font-size: 16px; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
    .pill { font-family: ui-monospace, monospace; font-size: 11px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--line-strong); background: var(--subtle); color: var(--ink2); }
    .pill.ok { border-color: #bbf7d0; background: #f0fdf4; color: var(--green); }
    .pill.alert { border-color: #fecaca; background: #fef2f2; color: var(--red); }
    main { max-width: 1260px; margin: 20px auto; padding: 0 20px 40px; display: flex; flex-direction: column; gap: 20px; }
    .card { background: var(--surface); border: 1px solid var(--line-strong); border-radius: 10px; padding: 18px 20px; }
    .row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
    h2 { margin: 0 0 4px; font-size: 16px; }
    .sub { margin: 0; font-size: 12.5px; color: var(--muted); }
    button { cursor: pointer; font-size: 12.5px; font-weight: 600; border-radius: 6px; padding: 9px 14px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); }
    button.primary { background: var(--navy); border-color: var(--navy); color: #fff; }
    button.primary:hover { background: #122d52; }
    button.danger { background: var(--red); border-color: var(--red); color: #fff; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .grid-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 14px; }
    .stat { border: 1px solid var(--line); background: var(--subtle); border-radius: 8px; padding: 12px 14px; }
    .stat .k { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .stat .v { font-family: ui-monospace, monospace; font-size: 20px; font-weight: 700; margin-top: 4px; color: var(--navy); }
    svg.chart { width: 100%; height: 230px; background: var(--subtle); border: 1px solid var(--line); border-radius: 8px; margin-top: 14px; display: block; }
    .drop { margin-top: 14px; border: 1.5px dashed var(--line-strong); border-radius: 8px; background: var(--subtle); padding: 18px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    select, input[type=file] { font-size: 12.5px; padding: 7px 10px; border: 1px solid var(--line-strong); border-radius: 6px; background: #fff; }
    .bars { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 12px; }
    .bar-box { border: 1px solid var(--line); border-radius: 6px; padding: 10px; background: var(--subtle); text-align: center; }
    .bar-track { height: 8px; background: var(--line); border-radius: 4px; overflow: hidden; margin-top: 6px; }
    .bar-fill { height: 100%; background: var(--teal); }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <span>SakshyaTrace — Local ENF Live &amp; Forensic Studio</span>
      <span class="pill ok">100% Offline · India 50 Hz Grid</span>
    </div>
    <div style="display:flex; gap:8px; align-items:center;">
      <span class="pill" id="hubStatus">Hub: connecting…</span>
      <button id="micBtn" class="primary" onclick="toggleMic()">Start Laptop Mic</button>
    </div>
  </header>

  <main>
    <!-- 1. LIVE HAND-TO-HAND 50 Hz MONITOR -->
    <section class="card">
      <div class="row">
        <div>
          <h2>1. Live Hand-to-Hand 50 Hz Grid Monitor (Phone + Laptop)</h2>
          <p class="sub">Streams real-time readings from Termux (<code>POST /ingest</code>) and/or your local laptop microphone every second.</p>
        </div>
        <span class="pill" id="spreadPill">Waiting for live devices…</span>
      </div>
      <div class="grid-cards" id="liveDeviceCards"></div>
      <svg id="liveChart" class="chart" viewBox="0 0 900 230"></svg>
    </section>

    <!-- 2. FORENSIC VIDEO / AUDIO ANALYZER -->
    <section class="card">
      <div class="row">
        <div>
          <h2>2. Blind Video / Audio ENF Matcher &amp; Multi-Cut Splice Visualizer</h2>
          <p class="sub">Drop any MP4 or WAV (even WhatsApp-compressed) to blindly recover its IST timestamp, inspect 50/100/150/200 Hz harmonics, and expose hidden cuts.</p>
        </div>
        <button id="exportJsonBtn" style="display:none;" onclick="downloadAnalysisJson()">Export JSON Report</button>
      </div>

      <div class="drop">
        <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
          <input type="file" id="mediaFile" accept=".mp4,.mov,.webm,.wav,.m4a,.mp3" />
          <select id="refSelect"></select>
        </div>
        <button id="analyzeBtn" class="primary" onclick="runAnalysis()">Analyze &amp; Visualize ENF</button>
      </div>

      <div id="analysisStatus" class="sub" style="margin-top:10px;"></div>

      <div id="analysisOutput" style="display:none; margin-top:14px;">
        <div class="grid-cards" id="analysisSummary"></div>
        <div class="bars" id="harmonicBars"></div>
        <svg id="matchChart" class="chart" viewBox="0 0 900 240"></svg>
        <div id="stepChartWrap" style="display:none; margin-top:14px;">
          <h3 style="margin:0 0 6px; font-size:13.5px;">Clock-Offset Step Proof (Multi-Cut / Deleted-Time Detector)</h3>
          <svg id="stepChart" class="chart" style="height:190px;" viewBox="0 0 900 190"></svg>
        </div>
      </div>
    </section>
  </main>

  <script>
    const COLORS = { phone1: "#1a3e6f", laptop: "#0e6b7e", phone2: "#166534" };
    let lastAnalysis = null;
    let refsLoaded = false;

    function renderLiveChart(series) {
      const svg = document.getElementById("liveChart");
      const devs = Object.keys(series);
      const allPts = devs.flatMap(d => series[d].filter(p => p.snr_db >= 6.5));
      if (allPts.length < 2) {
        svg.innerHTML = `<text x="450" y="120" text-anchor="middle" font-size="13" fill="#64748b">Waiting for locked ENF readings (SNR ≥ 6.5 dB) from Phone (Termux) or Laptop Mic…</text>`;
        return;
      }
      const freqs = allPts.map(p => p.grid_freq_hz);
      const fMin = Math.min(49.95, ...freqs) - 0.015;
      const fMax = Math.max(50.05, ...freqs) + 0.015;
      const L = 62, R = 880, T = 18, B = 200, W = R - L, H = B - T;
      const yOf = f => B - ((f - fMin) / Math.max(0.01, fMax - fMin)) * H;

      let out = `<line x1="${L}" y1="${T}" x2="${R}" y2="${T}" stroke="#e3e6eb"/>`
              + `<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#e3e6eb"/>`
              + `<text x="${L-8}" y="${T+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">${fMax.toFixed(3)}</text>`
              + `<text x="${L-8}" y="${B+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">${fMin.toFixed(3)}</text>`;

      const y50 = yOf(50.0);
      if (y50 >= T && y50 <= B) {
        out += `<line x1="${L}" y1="${y50}" x2="${R}" y2="${y50}" stroke="#94a3b8" stroke-dasharray="4 3"/>`
             + `<text x="${L-8}" y="${y50+4}" text-anchor="end" font-size="10" font-family="monospace" font-weight="700" fill="#1a3e6f">50.000</text>`;
      }

      devs.forEach((dev, di) => {
        const pts = series[dev].filter(p => p.snr_db >= 6.5).slice(-120);
        if (pts.length < 2) return;
        const col = COLORS[dev] || (di % 2 === 0 ? "#1a3e6f" : "#0e6b7e");
        const poly = pts.map((p, idx) => `${(L + (idx / Math.max(1, pts.length - 1)) * W).toFixed(1)},${yOf(p.grid_freq_hz).toFixed(1)}`).join(" ");
        out += `<polyline fill="none" stroke="${col}" stroke-width="2.2" points="${poly}"/>`;
        const last = pts[pts.length - 1];
        out += `<text x="${R-6}" y="${T + 14 + di*15}" text-anchor="end" font-size="11" font-family="monospace" font-weight="700" fill="${col}">${dev}: ${last.grid_freq_hz.toFixed(4)} Hz (${last.snr_db} dB)</text>`;
      });
      svg.innerHTML = out;
    }

    async function pollLive() {
      try {
        const res = await fetch("/api/live/state");
        const data = await res.json();
        document.getElementById("hubStatus").textContent = "Hub: LIVE";
        const btn = document.getElementById("micBtn");
        btn.textContent = data.mic_running ? "Stop Laptop Mic" : "Start Laptop Mic";
        btn.className = data.mic_running ? "danger" : "primary";

        if (!refsLoaded && data.reference_options) {
          const sel = document.getElementById("refSelect");
          sel.innerHTML = data.reference_options.map(o => `<option value="${o.id}">${o.label}</option>`).join("");
          refsLoaded = true;
        }

        const devs = Object.keys(data.latest || {});
        const cards = document.getElementById("liveDeviceCards");
        if (devs.length === 0) {
          cards.innerHTML = `<div class="stat"><div class="k">No live stream yet</div><div class="v" style="font-size:14px;color:#64748b;">Click "Start Laptop Mic" or start Termux</div></div>`;
        } else {
          cards.innerHTML = devs.map(d => {
            const p = data.latest[d];
            const ok = p.snr_db >= 6.5;
            return `<div class="stat"><div class="k">${d} · ${p.timestamp_ist.slice(11,19)} IST</div><div class="v">${p.grid_freq_hz.toFixed(5)} Hz</div><div class="sub" style="margin-top:4px;">SNR <b>${p.snr_db} dB</b> (${ok ? "LOCKED" : "WEAK/MUTED"}) · Dom ${p.dominant_harmonic_hz} Hz</div></div>`;
          }).join("");
        }

        const lockedVals = devs.map(d => data.latest[d]).filter(p => p.snr_db >= 6.5).map(p => p.grid_freq_hz);
        const sp = document.getElementById("spreadPill");
        if (lockedVals.length >= 2) {
          const spread = ((Math.max(...lockedVals) - Math.min(...lockedVals)) * 1000).toFixed(1);
          sp.textContent = `Multi-device live spread: ${spread} mHz`;
          sp.className = "pill ok";
        } else if (lockedVals.length === 1) {
          sp.textContent = `1 device locked on India 50 Hz`;
          sp.className = "pill ok";
        } else {
          sp.textContent = `No locked device (SNR < 6.5 dB)`;
          sp.className = "pill";
        }
        renderLiveChart(data.series || {});
      } catch (e) {
        document.getElementById("hubStatus").textContent = "Hub: offline";
      }
    }

    async function toggleMic() {
      const btn = document.getElementById("micBtn");
      btn.disabled = true;
      try { await fetch("/api/live/mic/toggle", { method: "POST" }); await pollLive(); }
      finally { btn.disabled = false; }
    }

    function renderMatchChart(d) {
      const svg = document.getElementById("matchChart");
      const f = d.freqs_hz || [];
      const ref = d.matched_ref_hz || [];
      if (f.length < 2) return;
      const all = ref.length === f.length ? f.concat(ref) : f;
      const fMin = Math.min(...all) - 0.01;
      const fMax = Math.max(...all) + 0.01;
      const L = 62, R = 880, T = 20, B = 212, W = R - L, H = B - T;
      const xOf = i => L + (i / Math.max(1, f.length - 1)) * W;
      const yOf = v => B - ((v - fMin) / Math.max(0.01, fMax - fMin)) * H;

      let out = `<line x1="${L}" y1="${T}" x2="${R}" y2="${T}" stroke="#e3e6eb"/>`
              + `<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#e3e6eb"/>`
              + `<text x="${L-8}" y="${T+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">${fMax.toFixed(3)}</text>`
              + `<text x="${L-8}" y="${B+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">${fMin.toFixed(3)}</text>`;

      if (ref.length === f.length) {
        const refPoly = ref.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
        out += `<polyline fill="none" stroke="#1a3e6f" stroke-width="2" stroke-dasharray="5 3" points="${refPoly}"/>`;
      }
      const clipPoly = f.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
      out += `<polyline fill="none" stroke="#0e6b7e" stroke-width="2" points="${clipPoly}"/>`;

      (d.classical_splices || []).forEach(sp => {
        const sx = L + (sp.cut_sec / Math.max(1, d.duration_sec)) * W;
        out += `<line x1="${sx}" y1="${T}" x2="${sx}" y2="${B}" stroke="#b91c1c" stroke-width="1.8" stroke-dasharray="3 2"/>`
             + `<text x="${sx+4}" y="${T+12}" font-size="9.5" font-family="monospace" fill="#b91c1c">${sp.cut_sec}s</text>`;
      });

      out += `<text x="${L+6}" y="${B+18}" font-size="10" font-family="monospace" fill="#0e6b7e">Solid Teal: Uploaded Clip ENF</text>`
           + `<text x="${L+240}" y="${B+18}" font-size="10" font-family="monospace" fill="#1a3e6f">Dashed Navy: Matched Indian Grid Ref</text>`
           + `<text x="${R}" y="${B+18}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">0s → ${Math.round(d.duration_sec)}s</text>`;
      svg.innerHTML = out;
    }

    function renderStepChart(steps, dur) {
      const wrap = document.getElementById("stepChartWrap");
      if (!steps || steps.length < 3) { wrap.style.display = "none"; return; }
      wrap.style.display = "block";
      const svg = document.getElementById("stepChart");
      const vals = steps.map(s => s.cumulative_deleted_sec);
      const yMin = Math.min(0, ...vals) - 10;
      const yMax = Math.max(20, ...vals) + 20;
      const L = 62, R = 880, T = 18, B = 160, W = R - L, H = B - T;
      const xOf = sec => L + (sec / Math.max(1, dur)) * W;
      const yOf = v => B - ((v - yMin) / Math.max(1, yMax - yMin)) * H;

      const poly = steps.map(s => `${xOf(s.video_sec).toFixed(1)},${yOf(s.cumulative_deleted_sec).toFixed(1)}`).join(" ");
      let out = `<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="#e3e6eb"/>`
              + `<text x="${L-8}" y="${T+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">${Math.round(yMax)}s</text>`
              + `<text x="${L-8}" y="${yOf(0)+4}" text-anchor="end" font-size="10" font-family="monospace" fill="#64748b">0s</text>`
              + `<polyline fill="none" stroke="#b91c1c" stroke-width="2.2" points="${poly}"/>`;
      steps.forEach(s => {
        out += `<circle cx="${xOf(s.video_sec).toFixed(1)}" cy="${yOf(s.cumulative_deleted_sec).toFixed(1)}" r="3.5" fill="#1a3e6f"/>`;
      });
      svg.innerHTML = out;
    }

    async function runAnalysis() {
      const fileInput = document.getElementById("mediaFile");
      if (!fileInput.files.length) { alert("Please select an MP4 or WAV file first."); return; }
      const btn = document.getElementById("analyzeBtn");
      const status = document.getElementById("analysisStatus");
      btn.disabled = true;
      status.textContent = "Extracting 800 Hz PCM via FFmpeg & running multi-harmonic 50/100/150/200 Hz ENF analysis…";
      try {
        const fd = new FormData();
        fd.append("file", fileInput.files[0]);
        fd.append("ref_id", document.getElementById("refSelect").value || "india_collapsed");
        const res = await fetch("/api/analyze", { method: "POST", body: fd });
        const d = await res.json();
        if (!res.ok) throw new Error(d.detail || "Analysis failed");
        lastAnalysis = d;
        document.getElementById("exportJsonBtn").style.display = "inline-block";
        document.getElementById("analysisOutput").style.display = "block";
        status.textContent = `Completed: ${d.file_name} (${d.duration_sec}s) against ${d.match.reference}`;

        document.getElementById("analysisSummary").innerHTML = `
          <div class="stat"><div class="k">Blind Recovered Start (IST)</div><div class="v" style="font-size:15px;">${d.match.matched ? d.match.predicted_start_ist : "No Match"}</div><div class="sub">Zero metadata read</div></div>
          <div class="stat"><div class="k">Pearson r / RMSE</div><div class="v">${d.match.pearson_r ?? "—"}</div><div class="sub">RMSE ${d.match.rmse_mhz ?? "—"} mHz · z=${d.match.z_score ?? "—"}</div></div>
          <div class="stat"><div class="k">Fused ENF SNR</div><div class="v">${d.fused_snr_db} dB</div><div class="sub">Dominant ${d.dominant_harmonic_hz} Hz harmonic</div></div>
          <div class="stat"><div class="k">Detected Splice Jumps</div><div class="v" style="color:${d.classical_splices.length ? '#b91c1c' : '#166534'}">${d.classical_splices.length}</div><div class="sub">${d.classical_splices.length ? "Candidate edits flagged" : "Continuous ENF curve"}</div></div>
        `;

        const hb = document.getElementById("harmonicBars");
        hb.innerHTML = Object.entries(d.per_harmonic_snr_db || {}).map(([k, v]) => {
          const pct = Math.max(0, Math.min(100, (v / 32) * 100));
          return `<div class="bar-box"><div style="font-family:monospace;font-weight:700;font-size:12px;">${k}: ${v} dB</div><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div></div>`;
        }).join("");

        renderMatchChart(d);
        renderStepChart(d.clock_steps, d.duration_sec);
      } catch (err) {
        status.textContent = "Error: " + err.message;
      } finally {
        btn.disabled = false;
      }
    }

    function downloadAnalysisJson() {
      if (!lastAnalysis) return;
      const blob = new Blob([JSON.stringify(lastAnalysis, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(lastAnalysis.file_name || "enf").replace(/[^a-zA-Z0-9_-]/g, "_")}_enf_report.json`;
      a.click();
    }

    pollLive();
    setInterval(pollLive, 1500);
  </script>
</body>
</html>
"""


@app.get("/", response_class=HTMLResponse)
def index() -> HTMLResponse:
    return HTMLResponse(DASHBOARD_HTML)


def main() -> None:
    _preload_todays_live_csvs()
    print("SakshyaTrace Local ENF Studio running at http://127.0.0.1:8765 (LAN ingest: http://0.0.0.0:8765/ingest)")
    uvicorn.run(app, host="0.0.0.0", port=8765, log_level="warning")


if __name__ == "__main__":
    main()
