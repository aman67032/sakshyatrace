"""Continuous Live Indian 50 Hz ENF Grid Logger (Windows, Linux, macOS & Android Termux).

Pure NumPy + Python stdlib + ffmpeg (no SciPy required so it installs cleanly on Termux).
Streams 800 Hz mono 16-bit PCM directly from the microphone (zero audio files saved to disk),
computes SNR-weighted 50/100/150/200 Hz multi-harmonic ENF every 1 second over an 8-second
rolling Hann window (49.82–50.18 Hz Indian CERC band), and appends 1 row/sec to a daily CSV.

Usage:
  Windows (auto-pick first mic):   python prototype/live_enf_logger.py
  Windows (list mics):             python prototype/live_enf_logger.py --list-devices
  Windows (specific mic):          python prototype/live_enf_logger.py --device "Microphone Array (...)"
  Android Termux (PulseAudio):     python live_enf_logger.py --mode pulse --out-dir /sdcard/Download/SakshyaTrace_ENF
  Offline smoke test on WAV:       python prototype/live_enf_logger.py --test-wav prototype/data/real_enf_india/phone1_145024.wav --max-seconds 15
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import platform
import re
import signal
import subprocess
import sys
import urllib.request
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np

IST = timezone(timedelta(hours=5, minutes=30))
FS = 800
WIN_SEC = 8
WIN_SAMPLES = FS * WIN_SEC
HOP_SAMPLES = FS  # 1 second
NFFT = 32768  # 0.0244 Hz bin spacing -> sub-mHz with quadratic interpolation
HARMONICS = (1, 2, 3, 4)  # 50, 100, 150, 200 Hz
F_LO_BASE = 49.82
F_HI_BASE = 50.18
MIN_HARM_SNR_DB = 3.0


class RollingEnfEstimator:
    """Fast real-time multi-harmonic ENF estimator using pure NumPy FFT."""

    def __init__(self, fs: int = FS, win_samples: int = WIN_SAMPLES, nfft: int = NFFT) -> None:
        self.fs = fs
        self.win_samples = win_samples
        self.nfft = nfft
        self.hann = np.hanning(win_samples).astype(np.float64)
        self.freqs_axis = np.fft.rfftfreq(nfft, d=1.0 / fs)
        self.df = float(self.freqs_axis[1] - self.freqs_axis[0])
        self.bands = []
        for k in HARMONICS:
            if k * 53.0 >= fs / 2.0:
                continue
            enf_idx = np.where((self.freqs_axis >= k * F_LO_BASE) & (self.freqs_axis <= k * F_HI_BASE))[0]
            center = k * 50.0
            noise_mask = ((self.freqs_axis >= center - 2.2) & (self.freqs_axis <= center - 0.65)) | (
                (self.freqs_axis >= center + 0.65) & (self.freqs_axis <= center + 2.2)
            )
            self.bands.append((k, enf_idx, noise_mask))

    def estimate(self, pcm_float: np.ndarray) -> Tuple[float, float, int]:
        """Return (fused_freq_hz, max_snr_db, dominant_harmonic_hz)."""
        seg = (pcm_float - np.mean(pcm_float)) * self.hann
        spec = np.abs(np.fft.rfft(seg, n=self.nfft)) ** 2

        w_sum = 0.0
        w_tot = 0.0
        best_snr = -99.0
        best_f = 50.0
        best_k = 1

        for k, enf_idx, noise_mask in self.bands:
            pk = int(enf_idx[int(np.argmax(spec[enf_idx]))])
            if 0 < pk < len(spec) - 1:
                a = np.log(max(float(spec[pk - 1]), 1e-30))
                b = np.log(max(float(spec[pk]), 1e-30))
                g = np.log(max(float(spec[pk + 1]), 1e-30))
                den = a - 2.0 * b + g
                p = float(np.clip(0.5 * (a - g) / den if abs(den) > 1e-18 else 0.0, -0.5, 0.5))
                est_f = float(self.freqs_axis[pk] + p * self.df) / k
            else:
                est_f = float(self.freqs_axis[pk]) / k

            noise_med = float(np.median(spec[noise_mask])) + 1e-30
            snr_db = float(10.0 * np.log10(max(float(spec[pk]), 1e-30) / noise_med))

            if snr_db > best_snr:
                best_snr = snr_db
                best_f = est_f
                best_k = k
            if snr_db >= MIN_HARM_SNR_DB:
                w = min(1000.0, max(0.0, (10.0 ** (snr_db / 10.0)) - 1.0))
                w_sum += w * est_f
                w_tot += w

        fused_f = (w_sum / w_tot) if w_tot > 1e-9 else best_f
        return round(fused_f, 5), round(best_snr, 2), best_k * 50


def list_windows_audio_devices() -> List[str]:
    proc = subprocess.run(
        ["ffmpeg", "-list_devices", "true", "-f", "dshow", "-i", "dummy"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    devices: List[str] = []
    for line in proc.stderr.splitlines():
        if "(audio)" in line:
            m = re.search(r'"([^"]+)"', line)
            if m:
                devices.append(m.group(1))
    return devices


def build_ffmpeg_capture_cmd(mode: str, device: Optional[str]) -> List[str]:
    if mode == "dshow":
        dev = device
        if not dev:
            devs = list_windows_audio_devices()
            if not devs:
                raise RuntimeError("No Windows audio input devices found via ffmpeg dshow.")
            dev = devs[0]
            print(f"Auto-selected microphone: {dev}")
        return [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "dshow",
            "-i",
            f"audio={dev}",
            "-ac",
            "1",
            "-ar",
            str(FS),
            "-f",
            "s16le",
            "pipe:1",
        ]
    if mode == "pulse":
        dev = device or "default"
        return [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "pulse",
            "-i",
            dev,
            "-ac",
            "1",
            "-ar",
            str(FS),
            "-f",
            "s16le",
            "pipe:1",
        ]
    if mode == "parec":
        return [
            "parec",
            "--format=s16le",
            f"--rate={FS}",
            "--channels=1",
        ]
    if mode == "alsa":
        dev = device or "default"
        return [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "alsa",
            "-i",
            dev,
            "-ac",
            "1",
            "-ar",
            str(FS),
            "-f",
            "s16le",
            "pipe:1",
        ]
    raise ValueError(f"Unsupported capture mode: {mode}")


def _csv_for_now(out_dir: Path, now_ist: datetime) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    return out_dir / f"india_enf_live_{now_ist.strftime('%Y%m%d')}.csv"


def _append_row(csv_path: Path, row: dict) -> None:
    is_new = not csv_path.exists() or csv_path.stat().st_size == 0
    with csv_path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["timestamp_utc", "timestamp_ist", "grid_freq_hz", "snr_db", "dominant_harmonic_hz"],
        )
        if is_new:
            writer.writeheader()
        writer.writerow(row)


def run_wav_smoke_test(wav_path: Path, max_seconds: int) -> None:
    with wave.open(str(wav_path), "rb") as wf:
        assert wf.getframerate() == FS, f"Expected {FS} Hz WAV, got {wf.getframerate()}"
        raw = wf.readframes(min(wf.getnframes(), FS * (WIN_SEC + max_seconds)))
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    est = RollingEnfEstimator()
    n_steps = 1 + (len(samples) - WIN_SAMPLES) // HOP_SAMPLES
    for i in range(min(max_seconds, n_steps)):
        chunk = samples[i * HOP_SAMPLES : i * HOP_SAMPLES + WIN_SAMPLES]
        f_hz, snr, dom = est.estimate(chunk)
        print(f"[test t={i + 4:2d}s] {f_hz:.5f} Hz | SNR {snr:5.2f} dB | Dom {dom} Hz")


def _push_reading(push_url: Optional[str], device_label: str, row: dict) -> None:
    if not push_url:
        return
    try:
        payload = json.dumps({**row, "device": device_label}).encode("utf-8")
        req = urllib.request.Request(
            push_url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=2.0):
            pass
    except Exception:
        pass  # Never block local CSV logging if Wi-Fi momentarily drops


def run_live_loop(
    mode: str,
    device: Optional[str],
    out_dir: Path,
    max_seconds: int = 0,
    push_url: Optional[str] = None,
    device_label: str = "laptop",
) -> None:
    cmd = build_ffmpeg_capture_cmd(mode, device)
    est = RollingEnfEstimator()
    buf = np.zeros(WIN_SAMPLES, dtype=np.float64)
    filled = 0
    rows_written = 0
    stop_flag = False

    def _handle_sig(_sig, _frame) -> None:
        nonlocal stop_flag
        stop_flag = True

    signal.signal(signal.SIGINT, _handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_sig)

    print(f"Starting continuous 50 Hz Indian ENF logger -> {out_dir}")
    print("Press Ctrl+C to stop cleanly. Warming up 8-second window...")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None
    bytes_per_hop = HOP_SAMPLES * 2  # 16-bit mono

    try:
        while not stop_flag:
            raw = proc.stdout.read(bytes_per_hop)
            if not raw or len(raw) < bytes_per_hop:
                err_msg = proc.stderr.read().decode("utf-8", errors="replace").strip() if proc.stderr else ""
                if err_msg:
                    print(f"ffmpeg stopped: {err_msg}", file=sys.stderr)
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
            csv_path = _csv_for_now(out_dir, now_ist)
            row = {
                "timestamp_utc": now_utc.isoformat(),
                "timestamp_ist": now_ist.isoformat(),
                "grid_freq_hz": f_hz,
                "snr_db": snr,
                "dominant_harmonic_hz": dom,
            }
            _append_row(csv_path, row)
            _push_reading(push_url, device_label, row)
            rows_written += 1
            status = "LOCKED" if snr >= 6.5 else "WEAK"
            print(
                f"[{now_ist.strftime('%H:%M:%S IST')}] {f_hz:.5f} Hz | SNR {snr:5.2f} dB ({status}) | Dom {dom} Hz | rows={rows_written}",
                flush=True,
            )
            if max_seconds > 0 and rows_written >= max_seconds:
                break
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
        print(f"Stopped cleanly. Total ENF readings logged: {rows_written}")


def run_termux_api_loop(
    out_dir: Path,
    max_seconds: int = 0,
    push_url: Optional[str] = None,
    device_label: str = "phone_termux",
) -> None:
    """Android Termux fallback using termux-microphone-record (works on Android 14–16)."""
    import tempfile
    import time

    est = RollingEnfEstimator()
    rows_written = 0
    stop_flag = False

    def _handle_sig(_sig, _frame) -> None:
        nonlocal stop_flag
        stop_flag = True

    signal.signal(signal.SIGINT, _handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_sig)

    print(f"Starting Termux-API 50 Hz Indian ENF logger -> {out_dir}")
    print("Requires Termux:API app (F-Droid) with Microphone permission. Press Ctrl+C to stop.")
    tmp_dir = Path(tempfile.gettempdir())
    rec_m4a = tmp_dir / "sakshya_enf_chunk.m4a"
    rec_wav = tmp_dir / "sakshya_enf_chunk.wav"

    while not stop_flag:
        if rec_m4a.exists():
            rec_m4a.unlink()
        if rec_wav.exists():
            rec_wav.unlink()

        t_start_utc = datetime.now(timezone.utc)
        subprocess.run(["termux-microphone-record", "-q"], check=False, capture_output=True)
        proc = subprocess.run(
            ["termux-microphone-record", "-f", str(rec_m4a), "-l", "12", "-e", "aac", "-r", "16000", "-c", "1"],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            print(f"termux-microphone-record failed: {proc.stderr or proc.stdout}", file=sys.stderr)
            break

        # Wait for 12-second recording to complete cleanly
        for _ in range(13):
            if stop_flag:
                break
            time.sleep(1.0)
        subprocess.run(["termux-microphone-record", "-q"], check=False, capture_output=True)
        time.sleep(0.5)

        if not rec_m4a.exists() or rec_m4a.stat().st_size < 1000:
            print("Waiting for microphone recording (ensure Termux:API app has Microphone permission)...")
            time.sleep(2.0)
            continue

        conv = subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(rec_m4a), "-ac", "1", "-ar", str(FS), "-sample_fmt", "s16", str(rec_wav)],
            capture_output=True,
            text=True,
        )
        if conv.returncode != 0 or not rec_wav.exists():
            continue

        with wave.open(str(rec_wav), "rb") as wf:
            raw = wf.readframes(wf.getnframes())
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
        n_steps = 1 + (len(samples) - WIN_SAMPLES) // HOP_SAMPLES
        for i in range(max(0, n_steps)):
            chunk = samples[i * HOP_SAMPLES : i * HOP_SAMPLES + WIN_SAMPLES]
            f_hz, snr, dom = est.estimate(chunk)
            ts_utc = t_start_utc + timedelta(seconds=4 + i)
            ts_ist = ts_utc.astimezone(IST)
            row = {
                "timestamp_utc": ts_utc.isoformat(),
                "timestamp_ist": ts_ist.isoformat(),
                "grid_freq_hz": f_hz,
                "snr_db": snr,
                "dominant_harmonic_hz": dom,
            }
            _append_row(_csv_for_now(out_dir, ts_ist), row)
            _push_reading(push_url, device_label, row)
            rows_written += 1
            status = "LOCKED" if snr >= 6.5 else "WEAK"
            print(
                f"[{ts_ist.strftime('%H:%M:%S IST')}] {f_hz:.5f} Hz | SNR {snr:5.2f} dB ({status}) | Dom {dom} Hz | rows={rows_written}",
                flush=True,
            )
            if max_seconds > 0 and rows_written >= max_seconds:
                stop_flag = True
                break
    print(f"Stopped cleanly. Total ENF readings logged: {rows_written}")


def _estimate_optical_100hz(luma_seq: np.ndarray, fps: float) -> Tuple[float, float]:
    """Estimate India 50 Hz grid frequency from 100 Hz aliased frame-brightness flicker."""
    n = len(luma_seq)
    if n < 30 or fps < 12.0:
        return 50.0, -99.0
    hann = np.hanning(n)
    sig = (luma_seq - np.mean(luma_seq)) * hann
    nfft = 8192
    spec = np.abs(np.fft.rfft(sig, n=nfft)) ** 2
    freqs = np.fft.rfftfreq(nfft, d=1.0 / fps)
    df = float(freqs[1] - freqs[0])

    k_fold = round(100.0 / fps)
    sign = 1.0 if (100.0 - k_fold * fps) >= 0 else -1.0
    f_alias_nom = abs(100.0 - k_fold * fps)
    if f_alias_nom < 0.8 or f_alias_nom > (fps / 2.0 - 0.8):
        return 50.0, -99.0

    band = np.where((freqs >= f_alias_nom - 0.40) & (freqs <= f_alias_nom + 0.40))[0]
    noise_mask = ((freqs >= max(0.3, f_alias_nom - 2.5)) & (freqs <= f_alias_nom - 0.7)) | (
        (freqs >= f_alias_nom + 0.7) & (freqs <= min(fps / 2.0 - 0.2, f_alias_nom + 2.5))
    )
    if len(band) == 0 or not np.any(noise_mask):
        return 50.0, -99.0

    pk = int(band[int(np.argmax(spec[band]))])
    if 0 < pk < len(spec) - 1:
        a = np.log(max(float(spec[pk - 1]), 1e-30))
        b = np.log(max(float(spec[pk]), 1e-30))
        g = np.log(max(float(spec[pk + 1]), 1e-30))
        den = a - 2.0 * b + g
        p = float(np.clip(0.5 * (a - g) / den if abs(den) > 1e-18 else 0.0, -0.5, 0.5))
        f_alias_est = float(freqs[pk] + p * df)
    else:
        f_alias_est = float(freqs[pk])

    f_100 = k_fold * fps + sign * f_alias_est
    f_grid = f_100 / 2.0
    noise_med = float(np.median(spec[noise_mask])) + 1e-30
    snr_db = float(10.0 * np.log10(max(float(spec[pk]), 1e-30) / noise_med))
    return round(f_grid, 5), round(snr_db, 2)


def run_camera_optical_loop(
    source: object,
    out_dir: Path,
    *,
    max_seconds: int = 0,
    is_file: bool = False,
) -> None:
    """Capture frames from webcam (int index) or video file and log 100 Hz optical ENF."""
    import time

    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError("opencv-python is required for --mode camera (pip install opencv-python).") from exc

    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open camera/video source: {source}")

    reported_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    fps = reported_fps if 10.0 <= reported_fps <= 120.0 else 30.0
    win_frames = int(round(WIN_SEC * fps))
    hop_frames = max(1, int(round(fps)))

    luma_buf: List[float] = []
    ts_buf: List[float] = []
    rows_written = 0
    frame_count = 0
    stop_flag = False

    def _handle_sig(_sig, _frame) -> None:
        nonlocal stop_flag
        stop_flag = True

    signal.signal(signal.SIGINT, _handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_sig)

    print(f"Starting Camera Optical 100 Hz ENF logger (source={source}, nominal {fps:.2f} fps) -> {out_dir}")
    if not is_file:
        print("Point camera at a stationary indoor wall lit by AC bulb/tube. Press Ctrl+C to stop.")

    try:
        while not stop_flag:
            ok, frame = cap.read()
            if not ok:
                break
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            luma_buf.append(float(np.mean(gray)))
            ts_buf.append(time.monotonic())
            frame_count += 1

            if len(luma_buf) > win_frames:
                luma_buf.pop(0)
                ts_buf.pop(0)

            if len(luma_buf) == win_frames and (frame_count % hop_frames == 0):
                eff_fps = fps
                if not is_file and len(ts_buf) >= 2:
                    dt = ts_buf[-1] - ts_buf[0]
                    if dt > 1.0:
                        eff_fps = (len(ts_buf) - 1) / dt

                f_hz, snr = _estimate_optical_100hz(np.asarray(luma_buf, dtype=np.float64), eff_fps)
                now_utc = datetime.now(timezone.utc)
                now_ist = now_utc.astimezone(IST)
                if not is_file:
                    out_dir.mkdir(parents=True, exist_ok=True)
                    csv_path = out_dir / f"india_optical_enf_live_{now_ist.strftime('%Y%m%d')}.csv"
                    _append_row(
                        csv_path,
                        {
                            "timestamp_utc": now_utc.isoformat(),
                            "timestamp_ist": now_ist.isoformat(),
                            "grid_freq_hz": f_hz,
                            "snr_db": snr,
                            "dominant_harmonic_hz": 100,
                        },
                    )
                rows_written += 1
                status = "LOCKED" if snr >= 6.5 else "WEAK"
                print(
                    f"[OPTICAL {now_ist.strftime('%H:%M:%S IST')} | {eff_fps:4.1f}fps] "
                    f"{f_hz:.5f} Hz | SNR {snr:5.2f} dB ({status}) | rows={rows_written}",
                    flush=True,
                )
                if max_seconds > 0 and rows_written >= max_seconds:
                    break
    finally:
        cap.release()
        print(f"Camera optical logger stopped cleanly. Total readings: {rows_written}")


def main() -> None:
    default_mode = "dshow" if platform.system() == "Windows" else "parec"
    parser = argparse.ArgumentParser(description="Continuous 50 Hz Indian ENF Grid Logger")
    parser.add_argument(
        "--mode",
        choices=["dshow", "pulse", "parec", "alsa", "termux-api", "camera"],
        default=default_mode,
    )
    parser.add_argument("--camera-index", type=int, default=0, help="OpenCV camera index for --mode camera")
    parser.add_argument("--device", type=str, default=None, help="Audio input device name")
    parser.add_argument("--list-devices", action="store_true", help="List Windows dshow audio devices")
    parser.add_argument("--out-dir", type=Path, default=Path(__file__).resolve().parent / "data" / "live_enf")
    parser.add_argument("--max-seconds", type=int, default=0, help="Stop after N readings (0 = run forever)")
    parser.add_argument("--test-wav", type=Path, default=None, help="Run offline smoke test on an 800 Hz WAV")
    parser.add_argument("--test-video", type=Path, default=None, help="Run optical ENF smoke test on a video file")
    parser.add_argument("--push-url", type=str, default=None, help="Optional local Wi-Fi hub URL (e.g. http://10.107.0.55:8765/ingest)")
    parser.add_argument("--device-label", type=str, default=None, help="Short device label for hub CSVs (e.g. phone1, laptop)")
    args = parser.parse_args()

    if args.list_devices:
        for idx, d in enumerate(list_windows_audio_devices()):
            print(f"[{idx}] {d}")
        return
    if args.test_wav:
        run_wav_smoke_test(args.test_wav, max_seconds=args.max_seconds or 10)
        return
    if args.test_video:
        run_camera_optical_loop(str(args.test_video), args.out_dir, max_seconds=args.max_seconds or 8, is_file=True)
        return
    if args.mode == "camera":
        run_camera_optical_loop(args.camera_index, args.out_dir, max_seconds=args.max_seconds, is_file=False)
        return

    if args.mode == "termux-api":
        run_termux_api_loop(
            args.out_dir,
            max_seconds=args.max_seconds,
            push_url=args.push_url,
            device_label=args.device_label or "phone_termux",
        )
        return

    run_live_loop(
        args.mode,
        args.device,
        args.out_dir,
        max_seconds=args.max_seconds,
        push_url=args.push_url,
        device_label=args.device_label or "laptop",
    )


if __name__ == "__main__":
    main()
