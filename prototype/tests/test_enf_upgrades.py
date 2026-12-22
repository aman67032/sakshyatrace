"""Tests for SNR-weighted multi-harmonic ENF fusion and Audio-vs-Optical ENF cross-check."""

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from enf import cross_check_audio_video_enf, extract_enf_trace, extract_fused_enf_trace


def _write_wav(path: Path, samples: np.ndarray, fs: int = 800) -> None:
    clipped = np.clip(samples, -0.95, 0.95)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(fs)
        wf.writeframes(pcm.tobytes())


def test_multi_harmonic_fusion_survives_alternating_harmonic_dropouts(tmp_path: Path) -> None:
    """First half has strong 100 Hz (50 Hz dead), second half has strong 50 Hz (100 Hz dead).

    Single-harmonic extraction fails on half the clip, whereas SNR-weighted multi-harmonic
    fusion tracks the true 50 Hz grid trajectory across the entire recording.
    """
    fs = 800
    dur = 40
    t = np.arange(fs * dur) / fs
    # Smoothly varying true grid frequency between 49.95 and 50.05 Hz
    true_f = 50.0 + 0.045 * np.sin(2.0 * np.pi * t / 25.0)
    phase = 2.0 * np.pi * np.cumsum(true_f) / fs

    rng = np.random.default_rng(42)
    noise = 0.02 * rng.standard_normal(len(t))

    half = len(t) // 2
    env50 = np.zeros_like(t)
    env50[half:] = 0.25
    env100 = np.zeros_like(t)
    env100[:half] = 0.25

    sig = env50 * np.sin(phase) + env100 * np.sin(2.0 * phase) + noise
    wav_path = tmp_path / "alternating_harmonics.wav"
    _write_wav(wav_path, sig, fs=fs)

    single = extract_enf_trace(wav_path, harmonics=(1, 2))
    fused = extract_fused_enf_trace(wav_path, harmonics=(1, 2))

    # Ground truth sampled at trace center times
    gt = np.array([50.0 + 0.045 * np.sin(2.0 * np.pi * ts / 25.0) for ts in fused.times_sec])
    single_err = float(np.mean(np.abs(np.asarray(single.freqs_hz) - gt)))
    fused_err = float(np.mean(np.abs(np.asarray(fused.freqs_hz) - gt)))

    assert fused.has_reliable_enf is True
    assert fused_err < 0.015
    assert fused_err < single_err


def test_audio_video_enf_crosscheck_verdicts() -> None:
    # 1. Grid family mismatch (50 Hz audio over 60 Hz optical lighting)
    mismatch = cross_check_audio_video_enf(
        audio_grid_hz=50, audio_snr_db=14.0, optical_grid_hz=60, optical_confidence="HIGH"
    )
    assert mismatch["verdict"] == "GRID_FAMILY_MISMATCH"

    # 2. Same grid family but diverging curves (dubbed from a different time)
    t = np.linspace(0, 2 * np.pi, 30)
    a_trace = (50.0 + 0.04 * np.sin(t)).tolist()
    v_trace_opp = (50.0 - 0.04 * np.sin(t)).tolist()
    div = cross_check_audio_video_enf(
        audio_grid_hz=50,
        audio_snr_db=12.0,
        optical_grid_hz=50,
        optical_confidence="HIGH",
        audio_trace_hz=a_trace,
        optical_trace_hz=v_trace_opp,
    )
    assert div["verdict"] == "TRACE_DIVERGENCE"

    # 3. Matching traces -> CONSISTENT
    cons = cross_check_audio_video_enf(
        audio_grid_hz=50,
        audio_snr_db=12.0,
        optical_grid_hz=50,
        optical_confidence="MEDIUM",
        audio_trace_hz=a_trace,
        optical_trace_hz=a_trace,
    )
    assert cons["verdict"] == "CONSISTENT"
    assert cons["correlation_r"] == 1.0

    # 4. Weak optical / low audio SNR -> INCONCLUSIVE (zero false positive)
    weak = cross_check_audio_video_enf(
        audio_grid_hz=50, audio_snr_db=3.5, optical_grid_hz=60, optical_confidence="HIGH"
    )
    assert weak["verdict"] == "INCONCLUSIVE"
