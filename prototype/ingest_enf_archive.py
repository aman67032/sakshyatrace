"""Local FFmpeg + Multi-Harmonic 50 Hz ENF Archive Ingestor (handles 10 GB+ videos).

Usage:
    python prototype/ingest_enf_archive.py "C:/Users/MSI1/Downloads/VID20261223152529.mp4"
    python prototype/ingest_enf_archive.py "clip.mp4" --start-ist "2026-12-23T15:25:29+05:30" --label "Hall Ref"
    python prototype/ingest_enf_archive.py "clip.mp4" --offline-only
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import subprocess
import tempfile
import urllib.request
import wave
from pathlib import Path

import numpy as np

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def infer_start_ist(path: Path, dur_sec: float) -> tuple[str, str]:
    """Infer IST start/end timestamps from VIDYYYYMMDDHHMMSS filename or file mtime."""
    m = re.search(r"(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})", path.name)
    if m:
        y, mo, d, hh, mm, ss = map(int, m.groups())
        start = dt.datetime(y, mo, d, hh, mm, ss, tzinfo=IST)
    else:
        mtime = dt.datetime.fromtimestamp(path.stat().st_mtime, tz=IST)
        start = mtime - dt.timedelta(seconds=round(dur_sec))
    end = start + dt.timedelta(seconds=round(dur_sec))
    return start.isoformat(), end.isoformat()


def extract_enf_local(media_path: Path) -> dict:
    """Stream any size video/audio via local FFmpeg to 8 kHz mono WAV and extract 50 Hz ENF."""
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "audio_8k.wav"
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(media_path), "-vn", "-ac", "1", "-ar", "8000", str(wav_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(str(wav_path), "rb") as wf:
            sr = wf.getframerate()
            pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0
        sha = hashlib.sha256(wav_path.read_bytes()[: 4 * 1024 * 1024]).hexdigest()

    dur_sec = len(pcm) / sr
    win_sec = 8
    n_frames = max(0, int(dur_sec) - win_sec + 1)
    if n_frames < 30:
        raise ValueError(f"Recording too short ({dur_sec:.1f}s); need >= 38 seconds for a 30s+ ENF reference.")

    n_fft = 65536
    freqs_fft = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    harmonics = [1, 2, 3, 4]
    hann = np.hanning(win_sec * sr)

    masks = {}
    for k in harmonics:
        s_idx = np.where((freqs_fft >= 49.65 * k) & (freqs_fft <= 50.35 * k))[0]
        n_idx = np.where(
            ((freqs_fft >= 48.0 * k) & (freqs_fft <= 49.2 * k))
            | ((freqs_fft >= 50.8 * k) & (freqs_fft <= 52.0 * k))
        )[0]
        masks[k] = (s_idx, n_idx)

    fused = np.zeros(n_frames, dtype=np.float64)
    snrs = np.zeros(n_frames, dtype=np.float64)
    h_snrs = {k: [] for k in harmonics}

    for i in range(n_frames):
        seg = pcm[i * sr : (i + win_sec) * sr] * hann
        mag = np.abs(np.fft.rfft(seg, n=n_fft)) ** 2
        num, den, best_snr = 0.0, 0.0, 0.0
        for k in harmonics:
            s_idx, n_idx = masks[k]
            p_sub = mag[s_idx]
            pk = int(np.argmax(p_sub))
            gi = s_idx[pk]
            if 0 < gi < len(mag) - 1:
                a, b, c = np.log(mag[gi - 1] + 1e-30), np.log(mag[gi] + 1e-30), np.log(mag[gi + 1] + 1e-30)
                denom = a - 2 * b + c
                delta = 0.5 * (a - c) / denom if abs(denom) > 1e-12 else 0.0
                f_est = (gi + float(np.clip(delta, -0.5, 0.5))) * (sr / n_fft) / k
            else:
                f_est = float(freqs_fft[gi]) / k
            noise_floor = float(np.median(mag[n_idx])) + 1e-30
            snr_lin = float(p_sub[pk]) / noise_floor
            snr_db = 10.0 * np.log10(max(1e-6, snr_lin))
            h_snrs[k].append(snr_db)
            w = max(0.0, snr_lin - 1.0)
            num += w * f_est
            den += w
            if snr_db > best_snr:
                best_snr = snr_db
        fused[i] = num / den if den > 0 else 50.0
        snrs[i] = best_snr

    best_k = max(harmonics, key=lambda k: float(np.median(h_snrs[k])))
    return {
        "duration_sec": dur_sec,
        "harmonic_hz": best_k * 50,
        "snr_db": round(float(np.median(snrs)), 2),
        "freqs": [round(float(v), 5) for v in fused],
        "source_name": media_path.name,
        "source_sha256": sha,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Extract 50 Hz ENF from large local video/audio & save to archive.")
    ap.add_argument("media", help="Path to local video or audio file (any size)")
    ap.add_argument("--start-ist", default="", help="Override IST start ISO timestamp (e.g. 2026-12-23T15:25:29+05:30)")
    ap.add_argument("--label", default="", help="Human-readable label for this reference window")
    ap.add_argument("--api", default="http://localhost:3000/api/enf/references", help="Archive API URL")
    ap.add_argument("--offline-only", action="store_true", help="Save JSON locally only without posting to API")
    args = ap.parse_args()

    media_path = Path(args.media).expanduser().resolve()
    if not media_path.exists():
        raise SystemExit(f"File not found: {media_path}")

    print(f"Extracting 50 Hz ENF locally via FFmpeg: {media_path.name} ({media_path.stat().st_size / 1e6:.1f} MB)...")
    res = extract_enf_local(media_path)
    if args.start_ist:
        start_dt = dt.datetime.fromisoformat(args.start_ist)
        end_dt = start_dt + dt.timedelta(seconds=round(res["duration_sec"]))
        start_ist, end_ist = start_dt.isoformat(), end_dt.isoformat()
    else:
        start_ist, end_ist = infer_start_ist(media_path, res["duration_sec"])

    label = args.label or f"Local Grid Ref ({media_path.stem} · {res['duration_sec']/60:.0f} min)"
    payload = {
        "label": label,
        "start_ist": start_ist,
        "end_ist": end_ist,
        "harmonic_hz": res["harmonic_hz"],
        "snr_db": res["snr_db"],
        "freqs": res["freqs"],
        "source_name": res["source_name"],
        "source_sha256": res["source_sha256"],
    }

    out_dir = Path(__file__).resolve().parent / "results" / "enf_archives"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / f"{media_path.stem}_enf_ref.json"
    out_file.write_text(json.dumps(payload), encoding="utf-8")
    print(f"[OK] Saved local offline JSON: {out_file} ({len(res['freqs'])}s, {res['harmonic_hz']} Hz, SNR {res['snr_db']} dB)")

    if not args.offline_only:
        try:
            req = urllib.request.Request(
                args.api,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=20) as resp:
                print(f"[OK] Synced to {args.api}: {resp.read().decode('utf-8')[:160]}")
        except Exception as e:
            print(f"[WARN] Could not sync to {args.api} ({e}) — offline JSON is safely saved above.")


if __name__ == "__main__":
    main()
