"""Empirical scalability, file-size, audio-duration, and peak-RAM benchmark for SakshyaTrace."""

from __future__ import annotations

import json
import os
import platform
import shutil
import sys
import tempfile
import time
import tracemalloc
import wave
from pathlib import Path
from typing import Any, Dict

import numpy as np

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from enf import detect_enf_splices, extract_enf_trace
from engine import run_case_analysis


def _dir_size_bytes(d: Path) -> Dict[str, Any]:
    files = [p for p in sorted(d.iterdir()) if p.is_file() and p.name != "ground_truth.json"]
    per_file = {p.name: p.stat().st_size for p in files}
    return {
        "file_count": len(files),
        "total_bytes": sum(per_file.values()),
        "total_mb": round(sum(per_file.values()) / (1024 * 1024), 3),
        "files_bytes": per_file,
    }


def _measure_case_run(label: str, case_dir: Path, tmp_root: Path) -> Dict[str, Any]:
    vault = tmp_root / f"vault_{label}"
    db = tmp_root / f"{label}.db"
    sizes = _dir_size_bytes(case_dir)

    tracemalloc.start()
    t0 = time.perf_counter()
    out = run_case_analysis(f"BENCH-{label.upper()}", case_dir, vault, db)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    return {
        "workload": label,
        "files_ingested": len(out["evidence_files"]),
        "total_input_mb": sizes["total_mb"],
        "events_extracted": len(out["events"]),
        "findings_emitted": len(out["findings"]),
        "wall_time_ms": elapsed_ms,
        "peak_python_heap_mb": round(peak_bytes / (1024 * 1024), 2),
        "files_breakdown_bytes": sizes["files_bytes"] if len(sizes["files_bytes"]) <= 12 else None,
    }


def _measure_long_audio(duration_sec: int, fs: int, tmp_root: Path) -> Dict[str, Any]:
    wav_path = tmp_root / f"long_{duration_sec}s.wav"
    t = np.arange(duration_sec * fs, dtype=np.float64) / fs
    # Clean 100 Hz ENF harmonic with a 0.08 Hz step splice halfway + speech-band noise
    rng = np.random.default_rng(42)
    half = len(t) // 2
    phase = np.empty_like(t)
    phase[:half] = 2.0 * np.pi * 100.00 * t[:half]
    phase[half:] = phase[half - 1] + 2.0 * np.pi * 100.16 * (t[half:] - t[half - 1])
    sig = 0.08 * np.sin(phase) + 0.12 * rng.standard_normal(len(t))
    pcm = np.clip(sig * 32767.0, -32768, 32767).astype(np.int16)

    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(fs)
        wf.writeframes(pcm.tobytes())

    size_mb = round(wav_path.stat().st_size / (1024 * 1024), 2)
    del t, phase, sig, pcm

    tracemalloc.start()
    t0 = time.perf_counter()
    tr = extract_enf_trace(wav_path)
    sp = detect_enf_splices(tr.times_sec, tr.freqs_hz)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    return {
        "duration_sec": duration_sec,
        "duration_min": round(duration_sec / 60.0, 1),
        "sample_rate_hz": fs,
        "wav_size_mb": size_mb,
        "wall_time_ms": elapsed_ms,
        "peak_python_heap_mb": round(peak_bytes / (1024 * 1024), 2),
        "snr_db_median": tr.snr_db_median,
        "splices_detected": len(sp),
        "detected_cut_sec": sp[0].cut_sec if sp else None,
    }


def main() -> None:
    base_dir = ROOT / "data" / "case_syn_001"
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)

        # 1. Baseline 8-file case (exact bytes & RAM)
        baseline = _measure_case_run("baseline_8_files", base_dir, tmp)

        # 2. 200-file multi-source case (bank CSVs + CDRs + 185 WhatsApp chats + PDFs + images + real ENF audio)
        dir_200 = tmp / "case_200_files"
        dir_200.mkdir()
        for p in base_dir.iterdir():
            if p.is_file() and p.name != "ground_truth.json":
                shutil.copy2(p, dir_200 / p.name)
        chat_template = (base_dir / "whatsapp_chat.txt").read_text(encoding="utf-8")
        bank_template = (base_dir / "bank_statement.csv").read_text(encoding="utf-8")
        for idx in range(1, 165):
            (dir_200 / f"wa_thread_{idx:03d}.txt").write_text(chat_template, encoding="utf-8")
        for idx in range(1, 29):
            (dir_200 / f"bank_batch_{idx:03d}.csv").write_text(bank_template, encoding="utf-8")

        stress_200 = _measure_case_run("stress_200_files", dir_200, tmp)

        # 3. Long-duration audio ENF benchmarks (10 min @ 8 kHz & 30 min @ 8 kHz & 10 min @ 44.1 kHz)
        audio_10m_8k = _measure_long_audio(600, 8000, tmp)
        audio_30m_8k = _measure_long_audio(1800, 8000, tmp)
        audio_10m_44k = _measure_long_audio(600, 44100, tmp)

    report = {
        "host_environment": {
            "os": platform.platform(),
            "python": platform.python_version(),
            "cpu_logical_cores": os.cpu_count(),
        },
        "baseline_case_syn_001": baseline,
        "high_volume_200_files": stress_200,
        "long_audio_benchmarks": [audio_10m_8k, audio_30m_8k, audio_10m_44k],
        "architectural_ceilings": {
            "vercel_serverless_post_limit_mb": 4.5,
            "browser_local_verify_practical_ram_limit_mb": 200,
            "browser_enf_default_window_cap_sec": 220,
            "python_offline_tested_audio_duration_min": 30.0,
            "low_end_4gb_ram_guidance": (
                "Keep browser /verify video drops <= 150 MB (Web Audio decodeAudioData expands compressed AAC/MP4 into 32-bit float PCM in RAM); "
                "use offline Python CLI/FastAPI for multi-hour recordings or 200+ file dockets."
            ),
        },
    }

    out_path = ROOT / "results" / "scalability_report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
