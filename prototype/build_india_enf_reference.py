"""Extract, align, cross-correlate, and collapse 50 Hz ENF traces from two overlapping Indian MP4 videos.

Never modifies original MP4 files. Extracts 800 Hz mono PCM audio via ffmpeg into
`prototype/data/real_enf_india/`, runs multi-harmonic (50/100/150/200 Hz) STFT ENF
extraction on both phones, aligns their timelines from MP4 metadata + overlap cross-correlation,
and collapses them via SNR-weighted fusion into `prototype/data/india_grid_ref_20261222.csv`.
"""

from __future__ import annotations

import csv
import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

PROTOTYPE_DIR = Path(__file__).resolve().parent
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from enf import _extract_single_harmonic, _read_wav_mono_float, extract_fused_enf_trace

IST = timezone(timedelta(hours=5, minutes=30))

VIDEO_1 = Path(r"C:\Users\MSI1\Downloads\20261222_145024.mp4")
VIDEO_2 = Path(r"C:\Users\MSI1\Downloads\VID20261222151624.mp4")

SCRATCH_DIR = PROTOTYPE_DIR / "data" / "real_enf_india"
OUT_CSV = PROTOTYPE_DIR / "data" / "india_grid_ref_20261222.csv"
OUT_REPORT = PROTOTYPE_DIR / "results" / "india_enf_collapse_report.json"


def probe_video_timing(mp4_path: Path) -> Dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        str(mp4_path),
    ]
    raw = subprocess.check_output(cmd, text=True)
    fmt = json.loads(raw).get("format", {})
    duration_sec = float(fmt["duration"])
    creation_iso = fmt.get("tags", {}).get("creation_time", "")
    # Android MP4 writes creation_time at file finalization (stop time)
    stop_utc = datetime.fromisoformat(creation_iso.replace("Z", "+00:00")).astimezone(timezone.utc)
    start_utc = stop_utc - timedelta(seconds=duration_sec)
    return {
        "file_name": mp4_path.name,
        "duration_sec": round(duration_sec, 3),
        "start_utc": start_utc,
        "stop_utc": stop_utc,
        "start_ist_iso": start_utc.astimezone(IST).isoformat(),
        "stop_ist_iso": stop_utc.astimezone(IST).isoformat(),
    }


def extract_mono_800hz_wav(mp4_path: Path, wav_path: Path) -> Path:
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    if wav_path.exists() and wav_path.stat().st_size > 100_000:
        return wav_path
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(mp4_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "800",
        "-sample_fmt",
        "s16",
        str(wav_path),
    ]
    subprocess.run(cmd, check=True)
    return wav_path


def analyze_harmonics(wav_path: Path) -> Dict[str, Any]:
    fs, samples = _read_wav_mono_float(wav_path)
    per_harmonic: Dict[str, Dict[str, float]] = {}
    for k in (1, 2, 3, 4):
        if k * 53.0 >= fs / 2.0:
            continue
        _t, f_hz, snrs = _extract_single_harmonic(samples, fs, k, win_sec=8.0, hop_sec=1.0, nfft=65536)
        per_harmonic[f"{k * 50}Hz"] = {
            "median_snr_db": round(float(np.median(snrs)), 2),
            "p90_snr_db": round(float(np.percentile(snrs, 90)), 2),
            "mean_freq_hz": round(float(np.mean(f_hz)), 5),
            "std_freq_hz": round(float(np.std(f_hz)), 5),
        }
    fused = extract_fused_enf_trace(wav_path, win_sec=8.0, hop_sec=1.0, harmonics=(1, 2, 3, 4))
    return {
        "per_harmonic": per_harmonic,
        "fused": fused,
    }


def find_overlap_lag_and_corr(
    t1_start: datetime,
    f1: List[float],
    t2_start: datetime,
    f2: List[float],
    max_lag_sec: int = 30,
) -> Dict[str, Any]:
    """Cross-correlate Phone 1 and Phone 2 across their overlapping recording window."""
    # Metadata offset: how many seconds after Phone 1 start did Phone 2 start?
    meta_offset_sec = int(round((t2_start - t1_start).total_seconds()))
    arr1 = np.asarray(f1, dtype=np.float64)
    arr2 = np.asarray(f2, dtype=np.float64)

    best_r = -1.0
    best_lag = 0
    best_n = 0
    zero_lag_r: Optional[float] = None

    for lag in range(-max_lag_sec, max_lag_sec + 1):
        shift = meta_offset_sec + lag
        # arr1[shift + i] aligns with arr2[i]
        i_start = max(0, -shift)
        i_end = min(len(arr2), len(arr1) - shift)
        n = i_end - i_start
        if n < 30:
            continue
        s1 = arr1[shift + i_start : shift + i_end]
        s2 = arr2[i_start:i_end]
        c1 = s1 - np.mean(s1)
        c2 = s2 - np.mean(s2)
        denom = float(np.linalg.norm(c1) * np.linalg.norm(c2))
        if denom < 1e-12:
            continue
        r = float(np.dot(c1, c2) / denom)
        if lag == 0:
            zero_lag_r = round(r, 4)
        if r > best_r:
            best_r = r
            best_lag = lag
            best_n = n

    return {
        "metadata_offset_sec": meta_offset_sec,
        "best_lag_adjustment_sec": best_lag,
        "effective_offset_sec": meta_offset_sec + best_lag,
        "overlap_samples": best_n,
        "zero_lag_pearson_r": zero_lag_r,
        "best_pearson_r": round(best_r, 4),
    }


def collapse_two_traces(
    t1_start: datetime,
    f1: List[float],
    snr1: List[float],
    f2: List[float],
    snr2: List[float],
    effective_offset_sec: int,
) -> List[Dict[str, Any]]:
    """Collapse Phone 1 and Phone 2 into one continuous SNR-weighted 1 Hz Indian grid series."""
    # Map every second index relative to t1_start (note: first STFT center is at +4.0s)
    total_len = max(len(f1), effective_offset_sec + len(f2))
    base_utc = t1_start + timedelta(seconds=4.0)
    rows: List[Dict[str, Any]] = []

    for idx in range(total_len):
        in1 = 0 <= idx < len(f1)
        idx2 = idx - effective_offset_sec
        in2 = 0 <= idx2 < len(f2)
        if not in1 and not in2:
            continue

        ts_utc = base_utc + timedelta(seconds=idx)
        ts_ist = ts_utc.astimezone(IST)

        if in1 and in2:
            w1 = max(0.05, 10.0 ** (snr1[idx] / 10.0))
            w2 = max(0.05, 10.0 ** (snr2[idx2] / 10.0))
            freq = (w1 * f1[idx] + w2 * f2[idx2]) / (w1 + w2)
            snr = max(snr1[idx], snr2[idx2])
            src = "PHONE1+PHONE2"
        elif in1:
            freq = f1[idx]
            snr = snr1[idx]
            src = "PHONE1"
        else:
            freq = f2[idx2]
            snr = snr2[idx2]
            src = "PHONE2"

        rows.append(
            {
                "timestamp_utc": ts_utc.isoformat(),
                "timestamp_ist": ts_ist.isoformat(),
                "grid_freq_hz": round(float(freq), 5),
                "snr_db": round(float(snr), 2),
                "source_phones": src,
            }
        )
    return rows


def main() -> None:
    print("Probing MP4 container metadata...")
    m1 = probe_video_timing(VIDEO_1)
    m2 = probe_video_timing(VIDEO_2)
    print(f"  Phone 1: {m1['start_ist_iso']} -> {m1['stop_ist_iso']} ({m1['duration_sec']}s)")
    print(f"  Phone 2: {m2['start_ist_iso']} -> {m2['stop_ist_iso']} ({m2['duration_sec']}s)")

    print("Extracting 800 Hz mono PCM WAVs via ffmpeg...")
    w1 = extract_mono_800hz_wav(VIDEO_1, SCRATCH_DIR / "phone1_145024.wav")
    w2 = extract_mono_800hz_wav(VIDEO_2, SCRATCH_DIR / "phone2_151624.wav")

    print("Running multi-harmonic (50/100/150/200 Hz) STFT ENF extraction on Phone 1...")
    a1 = analyze_harmonics(w1)
    print("Running multi-harmonic (50/100/150/200 Hz) STFT ENF extraction on Phone 2...")
    a2 = analyze_harmonics(w2)

    fused1 = a1["fused"]
    fused2 = a2["fused"]

    overlap = find_overlap_lag_and_corr(
        m1["start_utc"],
        fused1.freqs_hz,
        m2["start_utc"],
        fused2.freqs_hz,
        max_lag_sec=30,
    )

    # Use lag-adjusted offset only when overlap correlation is genuinely strong; else trust metadata
    eff_offset = (
        overlap["effective_offset_sec"]
        if overlap["best_pearson_r"] >= 0.45
        else overlap["metadata_offset_sec"]
    )
    collapsed = collapse_two_traces(
        m1["start_utc"],
        fused1.freqs_hz,
        fused1.snr_per_sec,
        fused2.freqs_hz,
        fused2.snr_per_sec,
        eff_offset,
    )

    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f, fieldnames=["timestamp_utc", "timestamp_ist", "grid_freq_hz", "snr_db", "source_phones"]
        )
        writer.writeheader()
        writer.writerows(collapsed)

    freqs_all = np.array([r["grid_freq_hz"] for r in collapsed], dtype=np.float64)
    snrs_all = np.array([r["snr_db"] for r in collapsed], dtype=np.float64)
    report = {
        "phone1": {
            "file": m1["file_name"],
            "start_ist": m1["start_ist_iso"],
            "stop_ist": m1["stop_ist_iso"],
            "duration_sec": m1["duration_sec"],
            "fused_median_snr_db": fused1.snr_db_median,
            "dominant_harmonic_hz": fused1.harmonic_used_hz,
            "has_reliable_enf": fused1.has_reliable_enf,
            "per_harmonic": a1["per_harmonic"],
        },
        "phone2": {
            "file": m2["file_name"],
            "start_ist": m2["start_ist_iso"],
            "stop_ist": m2["stop_ist_iso"],
            "duration_sec": m2["duration_sec"],
            "fused_median_snr_db": fused2.snr_db_median,
            "dominant_harmonic_hz": fused2.harmonic_used_hz,
            "has_reliable_enf": fused2.has_reliable_enf,
            "per_harmonic": a2["per_harmonic"],
        },
        "overlap_alignment": overlap,
        "collapsed_reference": {
            "csv_path": str(OUT_CSV),
            "total_seconds": len(collapsed),
            "total_minutes": round(len(collapsed) / 60.0, 2),
            "start_ist": collapsed[0]["timestamp_ist"] if collapsed else None,
            "end_ist": collapsed[-1]["timestamp_ist"] if collapsed else None,
            "mean_freq_hz": round(float(np.mean(freqs_all)), 5),
            "min_freq_hz": round(float(np.min(freqs_all)), 5),
            "max_freq_hz": round(float(np.max(freqs_all)), 5),
            "median_snr_db": round(float(np.median(snrs_all)), 2),
            "overlap_fused_seconds": sum(1 for r in collapsed if r["source_phones"] == "PHONE1+PHONE2"),
        },
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
