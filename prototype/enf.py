"""Offline 50/100/150 Hz multi-harmonic Electric Network Frequency (ENF) forensic signal processor."""

from __future__ import annotations

import math
import wave
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from scipy.signal import resample_poly


@dataclass
class ENFTraceResult:
    times_sec: List[float]
    freqs_hz: List[float]
    snr_per_sec: List[float]
    snr_db_median: float
    harmonic_used_hz: int
    has_reliable_enf: bool


@dataclass
class ENFSpliceEvent:
    cut_sec: float
    delta_hz: float
    freq_before: float
    freq_after: float


@dataclass
class ENFGridMatchResult:
    matched: bool
    matched_start_iso: Optional[str]
    correlation_r: float
    offset_sec: Optional[int]


def _read_wav_mono_float(wav_path: Path) -> Tuple[int, np.ndarray]:
    with wave.open(str(wav_path), "rb") as wf:
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    if sampwidth != 2:
        raise ValueError(f"Expected 16-bit PCM WAV, got sampwidth={sampwidth}")

    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float64)
    if n_channels > 1:
        samples = samples.reshape(-1, n_channels).mean(axis=1)
    samples = samples / 32768.0
    return framerate, samples


def _extract_single_harmonic(
    samples: np.ndarray,
    fs: int,
    harmonic_k: int,
    win_sec: float,
    hop_sec: float,
    nfft: int,
) -> Tuple[List[float], List[float], List[float]]:
    win_len = int(round(win_sec * fs))
    hop_len = int(round(hop_sec * fs))
    hann = np.hanning(win_len)
    freqs_axis = np.fft.rfftfreq(nfft, d=1.0 / fs)

    f_lo = harmonic_k * 49.88
    f_hi = harmonic_k * 50.12
    enf_mask = (freqs_axis >= f_lo) & (freqs_axis <= f_hi)
    enf_indices = np.where(enf_mask)[0]

    center = harmonic_k * 50.0
    noise_mask = ((freqs_axis >= center - 2.2) & (freqs_axis <= center - 0.65)) | (
        (freqs_axis >= center + 0.65) & (freqs_axis <= center + 2.2)
    )

    times_sec: List[float] = []
    freqs_hz: List[float] = []
    snr_per_sec: List[float] = []
    df = freqs_axis[1] - freqs_axis[0]

    n_steps = 1 + (len(samples) - win_len) // hop_len
    for step in range(n_steps):
        start = step * hop_len
        seg = samples[start : start + win_len]
        seg = (seg - np.mean(seg)) * hann
        spec = np.abs(np.fft.rfft(seg, n=nfft)) ** 2

        band_pow = spec[enf_indices]
        local_idx = int(np.argmax(band_pow))
        peak_bin = int(enf_indices[local_idx])

        if 0 < peak_bin < len(spec) - 1:
            alpha = np.log(max(spec[peak_bin - 1], 1e-30))
            beta = np.log(max(spec[peak_bin], 1e-30))
            gamma = np.log(max(spec[peak_bin + 1], 1e-30))
            denom = alpha - 2.0 * beta + gamma
            p = 0.5 * (alpha - gamma) / denom if abs(denom) > 1e-18 else 0.0
            p = float(np.clip(p, -0.5, 0.5))
            est_freq = float(freqs_axis[peak_bin] + p * df) / harmonic_k
        else:
            est_freq = float(freqs_axis[peak_bin]) / harmonic_k

        peak_power = float(spec[peak_bin])
        noise_median = float(np.median(spec[noise_mask])) + 1e-30
        snr_db = float(10.0 * np.log10(peak_power / noise_median))

        center_time = (start + win_len / 2.0) / fs
        times_sec.append(round(center_time, 3))
        freqs_hz.append(round(est_freq, 5))
        snr_per_sec.append(round(snr_db, 2))

    return times_sec, freqs_hz, snr_per_sec


def extract_enf_trace(
    wav_path: Path,
    win_sec: float = 8.0,
    hop_sec: float = 1.0,
    snr_threshold_db: float = 6.5,
    nfft: int = 65536,
    harmonics: Optional[Tuple[int, ...]] = None,
) -> ENFTraceResult:
    """Extract normalized 50 Hz ENF trace by selecting the strongest harmonic (50/100/150 Hz)."""
    fs, samples = _read_wav_mono_float(Path(wav_path))

    # Downsample any high-rate audio (8 kHz, 16 kHz, 22.05 kHz, 44.1 kHz, 48 kHz) to 800 Hz
    if fs > 1200:
        g = math.gcd(800, fs)
        samples = resample_poly(samples, 800 // g, fs // g)
        fs = 800

    if len(samples) < int(round(win_sec * fs)):
        raise ValueError("Audio shorter than analysis window")

    if harmonics is None:
        harmonics = (1,) if fs <= 450 else (1, 2, 3)

    best_k = harmonics[0]
    best_snr = -1e9
    best_res: Optional[Tuple[List[float], List[float], List[float]]] = None

    for k in harmonics:
        if k * 53.0 >= fs / 2.0:
            continue
        t_sec, f_hz, snrs = _extract_single_harmonic(samples, fs, k, win_sec, hop_sec, nfft)
        med_snr = float(np.median(snrs)) if snrs else -1e9
        if med_snr > best_snr:
            best_snr = med_snr
            best_k = k
            best_res = (t_sec, f_hz, snrs)

    assert best_res is not None
    times_sec, freqs_hz, snr_per_sec = best_res
    snr_db_median = round(best_snr, 2)
    return ENFTraceResult(
        times_sec=times_sec,
        freqs_hz=freqs_hz,
        snr_per_sec=snr_per_sec,
        snr_db_median=snr_db_median,
        harmonic_used_hz=best_k * 50,
        has_reliable_enf=(snr_db_median >= snr_threshold_db),
    )


def extract_reference_enf_from_wav(ref_wav_path: Path, win_sec: float = 8.0, hop_sec: float = 1.0) -> Tuple[List[float], List[float]]:
    """Extract clean 50 Hz grid reference curve from a 400 Hz H1_ref mains WAV."""
    res = extract_enf_trace(ref_wav_path, win_sec=win_sec, hop_sec=hop_sec, snr_threshold_db=0.0, harmonics=(1,))
    return res.times_sec, res.freqs_hz


def detect_enf_splices(
    times_sec: List[float],
    freqs_hz: List[float],
    jump_threshold_hz: float = 0.060,
) -> List[ENFSpliceEvent]:
    """Detect sudden frequency discontinuities indicating an audio cut or splice."""
    if len(freqs_hz) < 12:
        return []

    arr = np.asarray(freqs_hz, dtype=np.float64)
    # Compare across 4s separation so an 8s STFT transition across a splice shows full step height
    step_span = 4
    if len(arr) <= 2 * step_span + 4:
        return []

    diffs = np.abs(arr[step_span:] - arr[:-step_span])
    med = float(np.median(diffs))
    mad = float(np.median(np.abs(diffs - med))) + 1e-6
    thresh = max(jump_threshold_hz, 5.0 * mad)

    splices: List[ENFSpliceEvent] = []
    i = 2
    while i < len(diffs) - 2:
        if diffs[i] >= thresh:
            win_end = min(len(diffs) - 2, i + 7)
            local_rel = int(np.argmax(diffs[i:win_end]))
            peak_i = i + local_rel
            cut_time = 0.5 * (times_sec[peak_i] + times_sec[peak_i + step_span])
            splices.append(
                ENFSpliceEvent(
                    cut_sec=round(cut_time, 2),
                    delta_hz=round(float(diffs[peak_i]), 5),
                    freq_before=round(float(arr[peak_i]), 5),
                    freq_after=round(float(arr[peak_i + step_span]), 5),
                )
            )
            i = peak_i + 10
        else:
            i += 1
    return splices


def match_enf_to_grid(
    trace_times_sec: List[float],
    trace_freqs: List[float],
    grid_freqs: List[float],
    grid_timestamps: List[str],
    segment_start_idx: int = 2,
    segment_end_idx: Optional[int] = None,
    min_corr_r: float = 0.75,
) -> ENFGridMatchResult:
    """Slide a clean ENF trace segment over the reference grid log using Pearson r."""
    if segment_end_idx is None:
        segment_end_idx = len(trace_freqs) - 2

    seg = np.asarray(trace_freqs[segment_start_idx:segment_end_idx], dtype=np.float64)
    grid = np.asarray(grid_freqs, dtype=np.float64)

    m = len(seg)
    if m < 15 or len(grid) < m:
        return ENFGridMatchResult(False, None, 0.0, None)

    seg_centered = seg - np.mean(seg)
    seg_norm = float(np.linalg.norm(seg_centered))
    if seg_norm < 1e-9:
        return ENFGridMatchResult(False, None, 0.0, None)

    best_r = -1.0
    best_idx = 0

    for idx in range(0, len(grid) - m + 1):
        win = grid[idx : idx + m]
        win_centered = win - np.mean(win)
        win_norm = float(np.linalg.norm(win_centered))
        if win_norm < 1e-9:
            continue
        r = float(np.dot(seg_centered, win_centered) / (seg_norm * win_norm))
        if r > best_r:
            best_r = r
            best_idx = idx

    if best_r < min_corr_r:
        return ENFGridMatchResult(False, None, round(best_r, 4), None)

    # Both grid_timestamps[best_idx] and trace_times_sec[segment_start_idx] refer to window centers
    rec_start_idx = max(0, int(best_idx - segment_start_idx))
    matched_ts = datetime.fromisoformat(grid_timestamps[best_idx]) - timedelta(
        seconds=float(trace_times_sec[segment_start_idx])
    )

    return ENFGridMatchResult(
        matched=True,
        matched_start_iso=matched_ts.isoformat(),
        correlation_r=round(best_r, 4),
        offset_sec=rec_start_idx,
    )


# ---------------------------------------------------------------------------
# Reliability layer: significance + verdict taxonomy (no new dependencies)
# ---------------------------------------------------------------------------
MIN_RELIABLE_SNR_DB = 10.0
MIN_RELIABLE_TRACE_SEC = 30


def grid_match_significance(
    trace_freqs: List[float],
    grid_freqs: List[float],
    segment_start_idx: int = 2,
    segment_end_idx: Optional[int] = None,
) -> dict:
    """Empirical significance of the best grid correlation.

    p = (1 + #non-overlapping grid windows with r >= best) / (1 + #windows).
    Resolution is limited by grid length, so the minimum reportable p is
    1/(N+1); the returned `n_windows` makes that limit explicit.
    """
    if segment_end_idx is None:
        segment_end_idx = len(trace_freqs) - 2
    seg = np.asarray(trace_freqs[segment_start_idx:segment_end_idx], dtype=np.float64)
    grid = np.asarray(grid_freqs, dtype=np.float64)
    m = len(seg)
    if m < 15 or len(grid) < m + 5:
        return {"best_r": None, "p_value": None, "n_windows": 0, "z": None}
    sc = seg - seg.mean()
    sn = float(np.linalg.norm(sc))
    if sn < 1e-9:
        return {"best_r": None, "p_value": None, "n_windows": 0, "z": None}
    wins = np.lib.stride_tricks.sliding_window_view(grid, m)
    wc = wins - wins.mean(axis=1, keepdims=True)
    wn = np.linalg.norm(wc, axis=1)
    ok = wn > 1e-9
    r = np.full(len(wins), -1.0)
    r[ok] = (wc[ok] @ sc) / (wn[ok] * sn)
    best = int(np.argmax(r))
    best_r = float(r[best])
    # exclude windows overlapping the best one, then compare
    idx = np.arange(len(r))
    others = r[np.abs(idx - best) >= m]
    n = int(len(others))
    if n < 10:
        return {"best_r": round(best_r, 4), "p_value": None, "n_windows": n, "z": None}
    p = (1 + int(np.sum(others >= best_r))) / (1 + n)
    sd = float(np.std(others)) + 1e-9
    z = (best_r - float(np.mean(others))) / sd
    return {"best_r": round(best_r, 4), "p_value": round(p, 5), "n_windows": n, "z": round(z, 2)}


def assess_enf(trace: ENFTraceResult, splices: List[ENFSpliceEvent], phase_breaks: Optional[List[dict]] = None) -> dict:
    """Verdict taxonomy. A candidate splice is never reported as proof.

    CONSISTENT      - reliable ENF, no discontinuity found (NOT proof of authenticity)
    CANDIDATE_SPLICE- reliable ENF and >=1 discontinuity; needs examiner review
    UNCERTAIN       - ENF unusable (low SNR / too short / no hum): no conclusion either way
    """
    dur = float(trace.times_sec[-1] - trace.times_sec[0]) if len(trace.times_sec) > 1 else 0.0
    reasons = []
    if not trace.has_reliable_enf:
        reasons.append("no reliable mains hum detected")
    if trace.snr_db_median < MIN_RELIABLE_SNR_DB:
        reasons.append(f"median SNR {trace.snr_db_median:.1f} dB < {MIN_RELIABLE_SNR_DB:.0f} dB")
    if dur < MIN_RELIABLE_TRACE_SEC:
        reasons.append(f"trace {dur:.0f}s < {MIN_RELIABLE_TRACE_SEC}s")
    if reasons:
        return {"verdict": "UNCERTAIN", "reasons": reasons, "splices": [], "duration_sec": round(dur, 1)}

    arr = np.asarray(trace.freqs_hz, dtype=np.float64)
    span = 4
    diffs = np.abs(arr[span:] - arr[:-span]) if len(arr) > span else np.array([0.0])
    out = []
    for s in splices:
        tail = float(np.mean(diffs >= s.delta_hz))
        out.append({"cut_sec": s.cut_sec, "delta_hz": s.delta_hz, "tail_prob_within_recording": round(tail, 4)})
    pbs = phase_breaks or []
    flagged = bool(out or pbs)
    return {
        "verdict": "CANDIDATE_SPLICE" if flagged else "CONSISTENT",
        "reasons": [] if flagged else ["no discontinuity above threshold (absence is not proof of authenticity)"],
        "splices": out,
        "phase_breaks": pbs,
        "duration_sec": round(dur, 1),
        "snr_db_median": trace.snr_db_median,
    }


# ---------------------------------------------------------------------------
# Phase-continuity detector: catches cuts whose *frequency* step is tiny
# ---------------------------------------------------------------------------
def detect_phase_breaks(
    wav_path: Path,
    harmonic: int,
    center_freq_hz: float,
    half_band_hz: float = 1.0,
    fit_sec: float = 3.0,
    guard_sec: float = 0.5,
    step_sec: float = 0.25,
    min_jump_rad: float = 1.0,
) -> List[dict]:
    """Detect abrupt phase jumps in the mains tone (cut / paste / deletion).

    Band-passes the chosen harmonic, takes its analytic phase, fits a line on each
    side of every candidate point (excluding a guard zone for filter smear) and
    measures the mismatch of the two extrapolations at that point. A genuine
    continuous recording has near-zero mismatch; a cut at an arbitrary point lands
    at a random phase. Also fires on recorder pauses / codec frame drops, so it is
    a *candidate* cue only.
    """
    from scipy.signal import butter, hilbert, sosfiltfilt

    fs, x = _read_wav_mono_float(Path(wav_path))
    if fs > 1200:
        g = math.gcd(800, fs)
        x = resample_poly(x, 800 // g, fs // g)
        fs = 800
    f0 = harmonic * center_freq_hz
    lo, hi = max(1.0, f0 - half_band_hz), min(fs / 2 - 1.0, f0 + half_band_hz)
    if hi <= lo or len(x) < int(2 * fit_sec * fs) + 10:
        return []
    sos = butter(4, [lo, hi], btype="band", fs=fs, output="sos")
    ph = np.unwrap(np.angle(hilbert(sosfiltfilt(sos, x))))
    n = len(ph)
    W, G, S = int(fit_sec * fs), int(guard_sec * fs), max(1, int(step_sec * fs))
    pos = np.arange(W + G, n - W - G, S)
    if len(pos) < 8:
        return []
    jump = np.empty(len(pos))
    tl = np.arange(W - G) / fs
    for j, p in enumerate(pos):
        a = ph[p - W : p - G]
        b = ph[p + G : p + W]
        ca = np.polyfit(tl, a, 1)
        cb = np.polyfit(tl, b, 1)
        # extrapolate: end of left fit -> p ; start of right fit back -> p
        left_at_p = np.polyval(ca, tl[-1] + (G + 0) / fs)
        right_at_p = np.polyval(cb, -(G) / fs)
        jump[j] = abs(left_at_p - right_at_p)
    med = float(np.median(jump))
    mad = float(np.median(np.abs(jump - med))) * 1.4826 + 1e-6
    thr = max(min_jump_rad, med + 8.0 * mad)
    out: List[dict] = []
    i = 0
    while i < len(pos):
        if jump[i] >= thr:
            k = i
            while k + 1 < len(pos) and jump[k + 1] >= thr:
                k += 1
            pk = i + int(np.argmax(jump[i : k + 1]))
            out.append({"cut_sec": round(float(pos[pk]) / fs, 2), "phase_jump_rad": round(float(jump[pk]), 3)})
            i = k + 1
        else:
            i += 1
    return out
